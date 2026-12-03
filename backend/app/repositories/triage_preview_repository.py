"""Persistence for the `triage_previews` collection.

Previews live for `TRIAGE_PREVIEW_TTL_MINUTES` (TTL index on `createdAt`).
The TTL monitor runs about once a minute, so every read also filters on
`createdAt >= since`: an expired preview is never served.
"""

from datetime import datetime

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import DESCENDING

from app.core.database import TRIAGE_PREVIEWS
from app.repositories.base import Document, without_id
from app.schemas.triage import TriagePreviewDocument

# Only real AI answers are reused; a fallback preview is shown but never cached.
_AI_ONLY: Document = {"triage.source": "ai"}


class TriagePreviewRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[TRIAGE_PREVIEWS]

    @staticmethod
    def _to_model(doc: Document) -> TriagePreviewDocument:
        return TriagePreviewDocument.model_validate(without_id(doc))

    async def insert(self, preview: TriagePreviewDocument) -> None:
        await self._collection.insert_one(preview.to_mongo())

    async def find_recent_by_hash(
        self, description_hash: str, since: datetime
    ) -> TriagePreviewDocument | None:
        """The newest unexpired AI preview of exactly this description."""
        doc = await self._collection.find_one(
            {"descriptionHash": description_hash, "createdAt": {"$gte": since}, **_AI_ONLY},
            sort=[("createdAt", DESCENDING)],
        )
        return self._to_model(doc) if doc is not None else None

    async def get_reusable(
        self, preview_id: str, description_hash: str, since: datetime
    ) -> TriagePreviewDocument | None:
        """The preview `preview_id`, only if it is unexpired, an AI result, and
        was made for the same description."""
        doc = await self._collection.find_one(
            {
                "previewId": preview_id,
                "descriptionHash": description_hash,
                "createdAt": {"$gte": since},
                **_AI_ONLY,
            }
        )
        return self._to_model(doc) if doc is not None else None
