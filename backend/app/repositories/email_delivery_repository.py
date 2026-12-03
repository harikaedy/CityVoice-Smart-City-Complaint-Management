"""Persistence for `email_deliveries`: one record per (event, recipient).

`_id` is "<eventId>:<recipient>". The record is written after the provider
accepts a message, so a redelivered event skips every recipient already sent.
Two workers racing on the same key are harmless: the loser's duplicate-key
error is ignored.
"""

from datetime import datetime

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from app.core.database import EMAIL_DELIVERIES


class EmailDeliveryRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[EMAIL_DELIVERIES]

    async def was_sent(self, key: str) -> bool:
        return await self._collection.find_one({"_id": key}, projection={"_id": 1}) is not None

    async def mark_sent(self, key: str, at: datetime) -> None:
        try:
            await self._collection.insert_one({"_id": key, "sentAt": at})
        except DuplicateKeyError:
            pass  # a concurrent worker recorded it first
