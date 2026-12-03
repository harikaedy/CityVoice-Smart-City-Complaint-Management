"""Atomic named sequences in the `counters` collection.

`next_sequence` is a single-document atomic update. Call it OUTSIDE any
transaction: the counter is a hot document, and holding it inside a
transaction would serialise every concurrent create behind write conflicts.
The cost is the occasional gap when a later step fails, which is fine for
ticket numbers.
"""

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ReturnDocument

from app.core.database import COUNTERS
from app.repositories.base import MongoSession

TICKET_SEQUENCE = "complaint_ticket"
# Seed data owns CV-1001..CV-1015; live tickets always start above it.
TICKET_SEQUENCE_FLOOR = 1015


def format_ticket_id(sequence: int) -> str:
    return f"CV-{sequence:04d}"


class CounterRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[COUNTERS]

    async def next_sequence(self, name: str, floor: int = 0) -> int:
        """Atomically increment and return the sequence, never below `floor + 1`.

        Uses a pipeline update (MongoDB 4.2+) so the floor is applied in the
        same atomic operation as the increment, with no bootstrap step.
        """
        doc = await self._collection.find_one_and_update(
            {"_id": name},
            [{"$set": {"seq": {"$add": [{"$max": [{"$ifNull": ["$seq", 0]}, floor]}, 1]}}}],
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return int(doc["seq"])

    async def ensure_at_least(self, name: str, value: int, session: MongoSession = None) -> None:
        """Raise the sequence to `value` if it is lower (used by the seed)."""
        await self._collection.update_one(
            {"_id": name}, {"$max": {"seq": value}}, upsert=True, session=session
        )
