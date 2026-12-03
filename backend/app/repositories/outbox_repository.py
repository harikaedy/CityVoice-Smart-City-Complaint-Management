"""Persistence for the transactional `outbox` collection.

Claiming is lease based: a worker atomically flips one event at a time from
`pending` (or `processing` with an expired lease) to `processing`, stamping
`lockedBy`/`lockedUntil`. Any number of relay workers can poll concurrently;
`find_one_and_update` guarantees each claim goes to exactly one of them.
"""

from datetime import datetime, timedelta

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ASCENDING, ReturnDocument

from app.core.database import OUTBOX
from app.domain.enums import OutboxStatus
from app.repositories.base import MongoSession, without_id
from app.schemas.events import OutboxEvent

_MAX_ERROR_LENGTH = 2000


class OutboxRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[OUTBOX]

    async def add(self, event: OutboxEvent, session: MongoSession = None) -> None:
        """Insert an event; pass the unit-of-work session so it commits with
        the state change that produced it."""
        await self._collection.insert_one(event.to_mongo(), session=session)

    async def claim_batch(
        self,
        worker_id: str,
        now: datetime,
        lease: timedelta,
        batch_size: int,
    ) -> list[OutboxEvent]:
        """Atomically lease up to `batch_size` due events for `worker_id`.

        `attempts` is incremented at claim time, so an event whose worker
        crashed mid-dispatch (lease expired) still counts towards
        `maxAttempts` and a poison event cannot loop forever.
        """
        due = {
            "$or": [
                {"status": str(OutboxStatus.PENDING), "nextAttemptAt": {"$lte": now}},
                {"status": str(OutboxStatus.PROCESSING), "lockedUntil": {"$lte": now}},
            ]
        }
        claim = {
            "$set": {
                "status": str(OutboxStatus.PROCESSING),
                "lockedBy": worker_id,
                "lockedUntil": now + lease,
            },
            "$inc": {"attempts": 1},
        }
        claimed: list[OutboxEvent] = []
        for _ in range(batch_size):
            doc = await self._collection.find_one_and_update(
                due,
                claim,
                sort=[("nextAttemptAt", ASCENDING)],
                return_document=ReturnDocument.AFTER,
            )
            if doc is None:
                break
            claimed.append(OutboxEvent.model_validate(without_id(doc)))
        return claimed

    def _owned(self, event_id: str, worker_id: str) -> dict[str, str]:
        # Guard on the lease holder: if our lease expired and another worker
        # re-claimed the event, our late result must not overwrite theirs.
        return {
            "eventId": event_id,
            "lockedBy": worker_id,
            "status": str(OutboxStatus.PROCESSING),
        }

    async def mark_processed(self, event_id: str, worker_id: str, now: datetime) -> bool:
        result = await self._collection.update_one(
            self._owned(event_id, worker_id),
            {
                "$set": {
                    "status": str(OutboxStatus.PROCESSED),
                    "processedAt": now,
                    "lockedBy": None,
                    "lockedUntil": None,
                    "lastError": None,
                }
            },
        )
        return result.modified_count == 1

    async def mark_failed(
        self,
        event_id: str,
        worker_id: str,
        error: str,
        next_attempt_at: datetime,
    ) -> bool:
        """Release the lease and schedule a retry."""
        result = await self._collection.update_one(
            self._owned(event_id, worker_id),
            {
                "$set": {
                    "status": str(OutboxStatus.PENDING),
                    "nextAttemptAt": next_attempt_at,
                    "lastError": error[:_MAX_ERROR_LENGTH],
                    "lockedBy": None,
                    "lockedUntil": None,
                }
            },
        )
        return result.modified_count == 1

    async def mark_dead(self, event_id: str, worker_id: str, error: str, now: datetime) -> bool:
        """Dead-letter the event: kept (no TTL) for inspection and manual replay."""
        result = await self._collection.update_one(
            self._owned(event_id, worker_id),
            {
                "$set": {
                    "status": str(OutboxStatus.DEAD),
                    "lastError": error[:_MAX_ERROR_LENGTH],
                    "deadAt": now,
                    "lockedBy": None,
                    "lockedUntil": None,
                }
            },
        )
        return result.modified_count == 1
