"""Persistence for the `notifications` collection.

Created by the outbox `NotificationHandler`. Delivery is at-least-once, so
creation is an upsert keyed by the unique `(eventId, userId)` index: a
redelivered event never notifies anyone twice. Every read and write is scoped
to the caller's `userId`.
"""

from datetime import datetime

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import DESCENDING
from pymongo.errors import DuplicateKeyError

from app.core.database import NOTIFICATIONS
from app.repositories.base import Document
from app.schemas.notification import NotificationDocument, NotificationRead

_NEWEST_FIRST = [("createdAt", DESCENDING)]


def _object_id(value: str) -> ObjectId | None:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        return None


class NotificationRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[NOTIFICATIONS]

    @staticmethod
    def _to_read(doc: Document) -> NotificationRead:
        data = {key: value for key, value in doc.items() if key != "_id"}
        return NotificationRead.model_validate({**data, "id": str(doc["_id"])})

    async def create_once(self, notification: NotificationDocument) -> bool:
        """Insert unless this (event, user) pair exists. True if newly created."""
        try:
            result = await self._collection.update_one(
                {"eventId": notification.event_id, "userId": notification.user_id},
                {"$setOnInsert": notification.to_mongo()},
                upsert=True,
            )
        except DuplicateKeyError:
            return False  # a concurrent worker inserted it first
        return result.upserted_id is not None

    async def list_for_user(self, user_id: str, limit: int) -> list[NotificationRead]:
        """Unread first, then read; each newest first."""
        unread = await (
            self._collection.find({"userId": user_id, "readAt": None})
            .sort(_NEWEST_FIRST)
            .limit(limit)
            .to_list(length=limit)
        )
        remaining = limit - len(unread)
        read: list[Document] = []
        if remaining > 0:
            read = await (
                self._collection.find({"userId": user_id, "readAt": {"$ne": None}})
                .sort(_NEWEST_FIRST)
                .limit(remaining)
                .to_list(length=remaining)
            )
        return [self._to_read(doc) for doc in [*unread, *read]]

    async def count_unread(self, user_id: str) -> int:
        return await self._collection.count_documents({"userId": user_id, "readAt": None})

    async def mark_read(self, user_id: str, notification_id: str, at: datetime) -> bool:
        """Mark one of the user's notifications read. False if it isn't theirs
        (or doesn't exist); already-read ones keep their first `readAt`."""
        oid = _object_id(notification_id)
        if oid is None:
            return False
        result = await self._collection.update_one(
            {"_id": oid, "userId": user_id, "readAt": None}, {"$set": {"readAt": at}}
        )
        if result.matched_count == 1:
            return True
        return await self._collection.count_documents({"_id": oid, "userId": user_id}) == 1

    async def mark_all_read(self, user_id: str, at: datetime) -> int:
        result = await self._collection.update_many(
            {"userId": user_id, "readAt": None}, {"$set": {"readAt": at}}
        )
        return result.modified_count
