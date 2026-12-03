"""Outbox event handlers.

Delivery is at-least-once: if one handler fails, the whole event is retried
and handlers that already succeeded run again. Every handler must therefore
be idempotent (keyed on `eventId`) and tolerant of out-of-order delivery.
"""

import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable
from typing import Protocol

from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.clock import Clock, utcnow
from app.domain.enums import EventType
from app.repositories.audit_log_repository import AuditLogRepository
from app.repositories.complaint_repository import ComplaintRepository
from app.schemas.events import (
    ComplaintCreatedPayload,
    ComplaintStatusChangedPayload,
    ComplaintTriageRequestedPayload,
    OutboxEvent,
)
from app.services.triage_service import Triage, triage

TriageFn = Callable[[str], Awaitable[Triage]]

logger = logging.getLogger(__name__)


class EventHandler(Protocol):
    name: str

    async def handle(self, event: OutboxEvent) -> None: ...


class HandlerRegistry:
    """Maps each event type to the handlers subscribed to it."""

    def __init__(self) -> None:
        self._handlers: dict[EventType, list[EventHandler]] = defaultdict(list)

    def register(self, event_type: EventType, handler: EventHandler) -> None:
        self._handlers[event_type].append(handler)

    def handlers_for(self, event_type: EventType) -> list[EventHandler]:
        return list(self._handlers.get(event_type, []))


class AuditLogHandler:
    """Appends every domain event to `audit_log` exactly once (unique eventId)."""

    name = "audit_log"

    def __init__(self, repository: AuditLogRepository, clock: Clock = utcnow) -> None:
        self._repository = repository
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        inserted = await self._repository.record_once(
            event_id=event.event_id,
            event_type=str(event.type),
            aggregate_type=event.aggregate_type,
            aggregate_id=event.aggregate_id,
            payload=event.payload,
            occurred_at=event.created_at,
            recorded_at=self._clock(),
        )
        if not inserted:
            logger.debug("audit entry already recorded event_id=%s", event.event_id)


class NotificationHandler:
    """Stub for citizen/department notifications (SMS / WhatsApp / email).

    Today it emits a structured log line; a real channel adapter replaces the
    body without touching the relay. Real providers should pass `eventId` as
    their idempotency key.
    """

    name = "notification"

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if isinstance(payload, ComplaintCreatedPayload):
            message = (
                f"Complaint {payload.ticket_id} registered and routed to "
                f"{payload.department} ({payload.urgency})."
            )
            audience = payload.department
        elif isinstance(payload, ComplaintStatusChangedPayload):
            message = (
                f"Complaint {payload.ticket_id} moved from {payload.from_status} "
                f"to {payload.to_status}."
            )
            audience = "citizen"
        else:  # pragma: no cover - registry only routes known types here
            return
        logger.info(
            "notification queued event_id=%s type=%s ticket_id=%s audience=%s "
            "channel=log message=%r",
            event.event_id,
            event.type,
            event.aggregate_id,
            audience,
            message,
        )


class TriageStillUnavailableError(Exception):
    """AI triage fell back again; raised so the relay backs off and retries."""


class RetriageHandler:
    """Retries AI triage for a complaint saved with the fallback (F1).

    Idempotent: a complaint that is missing or no longer `triage.pending` is
    skipped, and every write is a compare-and-set on `triage.pending: true`.
    Only category, department, urgency, aiSummary and `triage` change; status,
    statusHistory and version are never touched. On the event's final attempt
    the fallback is kept and `pending` cleared, so a complaint never stays
    "pending" after its event would be dead-lettered.
    """

    name = "retriage"

    def __init__(
        self,
        complaints: ComplaintRepository,
        *,
        triage_fn: TriageFn = triage,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._triage = triage_fn
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if not isinstance(payload, ComplaintTriageRequestedPayload):  # pragma: no cover
            return
        ticket_id = payload.ticket_id
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None or not complaint.triage.pending:
            logger.debug("re-triage skipped (missing or settled) ticket_id=%s", ticket_id)
            return

        result = await self._triage(complaint.description)
        now = self._clock()

        if result.source == "ai":
            applied = await self._complaints.apply_ai_triage(
                ticket_id,
                category=result.category,
                department=result.department,
                urgency=result.urgency,
                ai_summary=result.summary,
                at=now,
                provider=result.provider,
            )
            if applied:
                logger.info(
                    "re-triage succeeded ticket_id=%s category=%s urgency=%s provider=%s attempt=%d",
                    ticket_id,
                    result.category,
                    result.urgency,
                    result.provider,
                    event.attempts,
                )
            return

        if event.is_final_attempt:
            await self._complaints.record_triage_attempt(ticket_id, at=now, give_up=True)
            logger.warning(
                "re-triage gave up ticket_id=%s attempts=%d; keeping fallback triage",
                ticket_id,
                event.attempts,
            )
            return

        if not await self._complaints.record_triage_attempt(ticket_id, at=now, give_up=False):
            return  # settled concurrently (e.g. by a redelivery); nothing left to retry
        raise TriageStillUnavailableError(
            f"AI triage still unavailable for {ticket_id} "
            f"(attempt {event.attempts}/{event.max_attempts})"
        )


RegistryFactory = Callable[[AsyncIOMotorDatabase], HandlerRegistry]


def build_default_registry(
    db: AsyncIOMotorDatabase, *, triage_fn: TriageFn = triage
) -> HandlerRegistry:
    registry = HandlerRegistry()
    audit = AuditLogHandler(AuditLogRepository(db))
    notify = NotificationHandler()
    retriage = RetriageHandler(ComplaintRepository(db), triage_fn=triage_fn)
    for event_type in EventType:
        registry.register(event_type, audit)
    # Citizen/department notifications only for user-visible changes.
    registry.register(EventType.COMPLAINT_CREATED, notify)
    registry.register(EventType.COMPLAINT_STATUS_CHANGED, notify)
    registry.register(EventType.COMPLAINT_TRIAGE_REQUESTED, retriage)
    return registry
