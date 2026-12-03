"""Persistence for the `media_uploads` collection (complaint photos).

`_id` is the Cloudinary publicId. An upload is owned by the user who sent it
and can be attached to exactly one complaint. Attaching is a compare-and-set
on `usedBy: null` that runs inside the complaint's transaction, so two
submissions can never attach the same photo.

Expiry: an unused upload carries `expireAt` (7 days after upload) and the TTL
index removes it at that time. Attaching `$unset`s `expireAt` in the same
write, so a used photo never expires. Only the database row is removed by the
TTL; the Cloudinary asset is not deleted.
"""

from datetime import datetime, timedelta

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase

from app.core.database import MEDIA_UPLOADS
from app.repositories.base import Document, MongoSession
from app.schemas.media import StoredImage


# An unused upload (or a released claim) stays available this long.
UNUSED_UPLOAD_TTL = timedelta(days=7)


class MediaRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[MEDIA_UPLOADS]

    async def insert(
        self,
        *,
        image: StoredImage,
        owner_id: str,
        byte_count: int,
        created_at: datetime,
        expire_at: datetime,
    ) -> None:
        await self._collection.insert_one(
            {
                "_id": image.public_id,
                "ownerId": owner_id,
                "url": image.url,
                "width": image.width,
                "height": image.height,
                "bytes": byte_count,
                "createdAt": created_at,
                "usedBy": None,
                "expireAt": expire_at,
            }
        )

    async def get_unused(self, public_id: str, owner_id: str) -> StoredImage | None:
        """The upload if `owner_id` uploaded it and nothing has attached it yet."""
        doc: Document | None = await self._collection.find_one(
            {"_id": public_id, "ownerId": owner_id, "usedBy": None}
        )
        if doc is None:
            return None
        return StoredImage(
            public_id=str(doc["_id"]),
            url=str(doc["url"]),
            width=int(doc["width"]),
            height=int(doc["height"]),
        )

    async def claim(
        self, public_id: str, owner_id: str, ticket_id: str, session: MongoSession = None
    ) -> bool:
        """Compare-and-set `usedBy: null -> ticketId`. False when zero documents
        matched (unknown, someone else's, or already attached)."""
        result = await self._collection.update_one(
            {"_id": public_id, "ownerId": owner_id, "usedBy": None},
            {"$set": {"usedBy": ticket_id}, "$unset": {"expireAt": ""}},
            session=session,
        )
        return result.matched_count == 1

    async def release(
        self, public_id: str, ticket_id: str, *, expire_at: datetime, session: MongoSession = None
    ) -> bool:
        """Undo a claim made by this ticket (only used when there is no
        transaction to roll it back). The photo expires again."""
        result = await self._collection.update_one(
            {"_id": public_id, "usedBy": ticket_id},
            {"$set": {"usedBy": None, "expireAt": expire_at}},
            session=session,
        )
        return result.matched_count == 1
