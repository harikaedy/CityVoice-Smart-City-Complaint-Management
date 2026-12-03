"""Persistence for the `share_links` collection.

At most one active (non-revoked) link per complaint: creating returns the
active one if it exists (atomic upsert on `{ticketId, revoked: false}`).
Revoked links are kept with `revoked: true` so their tokens stay dead.
"""

from datetime import datetime

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ReturnDocument

from app.core.database import SHARE_LINKS
from app.repositories.base import Document, without_id
from app.schemas.share import ShareLinkDocument


class ShareLinkRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[SHARE_LINKS]

    @staticmethod
    def _to_model(doc: Document) -> ShareLinkDocument:
        return ShareLinkDocument.model_validate(without_id(doc))

    async def get_or_create_active(self, link: ShareLinkDocument) -> ShareLinkDocument:
        """The complaint's active link, or `link` inserted as the new one."""
        on_insert = {
            key: value
            for key, value in link.to_mongo().items()
            if key not in {"ticketId", "revoked"}  # supplied by the filter on insert
        }
        doc = await self._collection.find_one_and_update(
            {"ticketId": link.ticket_id, "revoked": False},
            {"$setOnInsert": on_insert},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return self._to_model(doc)

    async def get_active_by_token(self, token: str) -> ShareLinkDocument | None:
        doc = await self._collection.find_one({"token": token, "revoked": False})
        return self._to_model(doc) if doc is not None else None

    async def revoke(self, ticket_id: str, at: datetime) -> int:
        result = await self._collection.update_many(
            {"ticketId": ticket_id, "revoked": False},
            {"$set": {"revoked": True, "revokedAt": at}},
        )
        return result.modified_count
