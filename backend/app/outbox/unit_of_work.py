"""Unit of work: groups a state change and its outbox event into one
MongoDB multi-document transaction.

Two entry points:

* `run(work)` — preferred. Delegates to Motor's `session.with_transaction`,
  which retries the WHOLE callback on `TransientTransactionError` and the
  commit on `UnknownTransactionCommitResult`. `work` may therefore run more
  than once and must only touch the database through the given session.
* `transaction()` — an `async with` block for simple cases. It retries the
  commit on `UnknownTransactionCommitResult`; a `TransientTransactionError`
  raised by the body propagates (a context manager cannot re-run its body).

Degraded mode: on a standalone mongod (or mongomock) transactions are not
available. The session is then `None`, writes are applied one by one, and a
warning is logged once. The outbox still works; only the atomicity between
the state change and its event is lost.
"""

import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Protocol, TypeVar

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorClientSession
from pymongo.errors import PyMongoError
from pymongo.read_concern import ReadConcern
from pymongo.write_concern import WriteConcern

logger = logging.getLogger(__name__)

T = TypeVar("T")

Session = AsyncIOMotorClientSession | None
Work = Callable[[Session], Awaitable[T]]

_COMMIT_RETRY_SECONDS = 120.0
_degraded_warning_logged = False


class UnitOfWork(Protocol):
    """What services depend on; tests can supply a fake."""

    def transaction(self) -> AbstractAsyncContextManager[Session]: ...

    async def run(self, work: Work[T]) -> T: ...


def _warn_degraded_once() -> None:
    global _degraded_warning_logged
    if not _degraded_warning_logged:
        _degraded_warning_logged = True
        logger.warning(
            "MongoDB transactions unavailable (standalone server or disabled); "
            "complaint writes and outbox events are NOT atomic. "
            "Use a replica set (e.g. Atlas) in production."
        )


class MongoUnitOfWork:
    def __init__(self, client: AsyncIOMotorClient, *, transactions_enabled: bool) -> None:
        self._client = client
        self._enabled = transactions_enabled

    @property
    def transactional(self) -> bool:
        return self._enabled

    async def run(self, work: Work[T]) -> T:
        if not self._enabled:
            _warn_degraded_once()
            return await work(None)
        async with await self._client.start_session() as session:
            result: T = await session.with_transaction(
                work,
                read_concern=ReadConcern("majority"),
                write_concern=WriteConcern("majority"),
            )
            return result

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[Session]:
        if not self._enabled:
            _warn_degraded_once()
            yield None
            return
        async with await self._client.start_session() as session:
            session.start_transaction(
                read_concern=ReadConcern("majority"),
                write_concern=WriteConcern("majority"),
            )
            try:
                yield session
            except BaseException:
                if session.in_transaction:
                    await session.abort_transaction()
                raise
            await self._commit_with_retry(session)

    @staticmethod
    async def _commit_with_retry(session: AsyncIOMotorClientSession) -> None:
        deadline = time.monotonic() + _COMMIT_RETRY_SECONDS
        while True:
            try:
                await session.commit_transaction()
                return
            except PyMongoError as exc:
                retryable = exc.has_error_label("UnknownTransactionCommitResult")
                if retryable and time.monotonic() < deadline:
                    logger.warning("retrying transaction commit: %s", exc)
                    continue
                raise
