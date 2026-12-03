"""Persistence for the `audit_log` collection (written by the outbox relay)."""

from datetime import datetime
from typing import Any

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from app.core.database import AUDIT_LOG


class AuditLogRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[AUDIT_LOG]

    async def record_once(
        self,
        *,
        event_id: str,
        event_type: str,
        aggregate_type: str,
        aggregate_id: str,
        payload: dict[str, Any],
        occurred_at: datetime,
        recorded_at: datetime,
    ) -> bool:
        """Idempotent insert keyed by `eventId`. Returns True if newly recorded.

        Redelivery of the same event (at-least-once relay) is a no-op.
        """
        try:
            result = await self._collection.update_one(
                {"eventId": event_id},
                {
                    "$setOnInsert": {
                        "eventId": event_id,
                        "type": event_type,
                        "aggregateType": aggregate_type,
                        "aggregateId": aggregate_id,
                        "payload": payload,
                        "occurredAt": occurred_at,
                        "recordedAt": recorded_at,
                    }
                },
                upsert=True,
            )
        except DuplicateKeyError:
            # Two workers raced on the same upsert; the unique index kept one.
            return False
        return result.upserted_id is not None
