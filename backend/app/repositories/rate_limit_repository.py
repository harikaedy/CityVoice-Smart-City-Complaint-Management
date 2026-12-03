"""Fixed-window counters in the `rate_limits` collection.

One document per (key, window): `{_id, count, expiresAt}`. Incrementing is a
single atomic `$inc` upsert, so counters hold across several API processes.
A TTL index on `expiresAt` removes finished windows.
"""

from datetime import datetime

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ReturnDocument

from app.core.database import RATE_LIMITS


class RateLimitRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[RATE_LIMITS]

    async def increment(self, key: str, expires_at: datetime, by: int = 1) -> int:
        """Add `by` to the window counter `key` and return the new count."""
        doc = await self._collection.find_one_and_update(
            {"_id": key},
            {"$inc": {"count": by}, "$setOnInsert": {"expiresAt": expires_at}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        # None only if the window expired and was purged in between.
        return int(doc["count"]) if doc is not None else by
