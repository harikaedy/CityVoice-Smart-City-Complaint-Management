r"""Outbox relay: polls the outbox, dispatches events to handlers, records
the outcome.

    claim batch (lease) -> for each event: run handlers -> processed
                                         \-> error: retry with backoff, or dead

Runs in-process with the API (`outbox_relay_enabled=True`) or as N standalone
workers (`python -m app.outbox.worker`); leases make concurrent workers safe.
"""

import asyncio
import contextlib
import logging
import os
import socket
import uuid
from datetime import timedelta

from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.outbox.handlers import HandlerRegistry
from app.repositories.outbox_repository import OutboxRepository
from app.schemas.events import OutboxEvent

logger = logging.getLogger(__name__)

MAX_BACKOFF_SECONDS = 300
_MAX_IDLE_BACKOFF_SECONDS = 30.0


def retry_delay(attempts: int) -> timedelta:
    """Exponential backoff after the n-th failed attempt: 2, 4, 8 ... 300 s."""
    return timedelta(seconds=min(2**attempts, MAX_BACKOFF_SECONDS))


def make_worker_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:8]}"


class OutboxRelay:
    def __init__(
        self,
        db: AsyncIOMotorDatabase,
        registry: HandlerRegistry,
        settings: Settings,
        *,
        worker_id: str | None = None,
        clock: Clock = utcnow,
    ) -> None:
        self._outbox = OutboxRepository(db)
        self._registry = registry
        self._poll_interval = settings.outbox_poll_interval_seconds
        self._batch_size = settings.outbox_batch_size
        self._lease = timedelta(seconds=settings.outbox_lease_seconds)
        self._clock = clock
        self.worker_id = worker_id or make_worker_id()
        self._stop_event = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    # ---- lifecycle -----------------------------------------------------

    async def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self.run_forever(), name=f"outbox-relay-{self.worker_id}")
        logger.info("outbox relay started worker_id=%s", self.worker_id)

    def request_stop(self) -> None:
        self._stop_event.set()

    async def stop(self, timeout: float = 10.0) -> None:
        """Finish the in-flight event, then exit. Cancels after `timeout`."""
        self.request_stop()
        if self._task is None:
            return
        try:
            await asyncio.wait_for(asyncio.shield(self._task), timeout=timeout)
        except TimeoutError:
            logger.warning("outbox relay did not stop in %.1fs; cancelling", timeout)
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
        self._task = None
        logger.info("outbox relay stopped worker_id=%s", self.worker_id)

    # ---- loop ----------------------------------------------------------

    async def run_forever(self) -> None:
        idle_delay = self._poll_interval
        while not self._stop_event.is_set():
            try:
                handled = await self.run_once()
                idle_delay = self._poll_interval
            except Exception:
                # Typically the database is unreachable; back off and retry.
                logger.exception("outbox relay iteration failed; backing off %.1fs", idle_delay)
                handled = 0
                idle_delay = min(idle_delay * 2, _MAX_IDLE_BACKOFF_SECONDS)
            if handled == 0:
                await self._sleep(idle_delay)

    async def _sleep(self, seconds: float) -> None:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self._stop_event.wait(), timeout=seconds)

    async def run_once(self) -> int:
        """Claim one batch and dispatch it. Returns the number of events handled."""
        events = await self._outbox.claim_batch(
            worker_id=self.worker_id,
            now=self._clock(),
            lease=self._lease,
            batch_size=self._batch_size,
        )
        for event in events:
            await self._process(event)
        return len(events)

    async def _process(self, event: OutboxEvent) -> None:
        # `attempts` was incremented when the event was claimed.
        if event.attempts > event.max_attempts:
            await self._outbox.mark_dead(
                event.event_id,
                self.worker_id,
                event.last_error or "max attempts exceeded (lease expired repeatedly)",
                self._clock(),
            )
            logger.error("outbox event dead-lettered event_id=%s type=%s", event.event_id, event.type)
            return

        try:
            for handler in self._registry.handlers_for(event.type):
                await handler.handle(event)
        except Exception as exc:
            await self._on_failure(event, exc)
            return

        if not await self._outbox.mark_processed(event.event_id, self.worker_id, self._clock()):
            logger.warning(
                "outbox event processed but lease was lost event_id=%s; it may be redelivered",
                event.event_id,
            )
        else:
            logger.debug("outbox event processed event_id=%s type=%s", event.event_id, event.type)

    async def _on_failure(self, event: OutboxEvent, exc: Exception) -> None:
        error = f"{type(exc).__name__}: {exc}"
        now = self._clock()
        if event.attempts >= event.max_attempts:
            await self._outbox.mark_dead(event.event_id, self.worker_id, error, now)
            logger.error(
                "outbox event dead-lettered event_id=%s type=%s attempts=%d error=%s",
                event.event_id,
                event.type,
                event.attempts,
                error,
            )
            return
        delay = retry_delay(event.attempts)
        await self._outbox.mark_failed(event.event_id, self.worker_id, error, now + delay)
        logger.warning(
            "outbox event failed event_id=%s type=%s attempts=%d retry_in=%ss error=%s",
            event.event_id,
            event.type,
            event.attempts,
            int(delay.total_seconds()),
            error,
        )
