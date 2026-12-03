"""Persistence for the `geocode_search_cache` collection.

Keyed by `_id` = "lang:normalised query" (lower-cased, whitespace collapsed),
so repeated searches for the same place share one Nominatim call. A TTL index
on `createdAt` keeps entries for `GEOCODE_CACHE_TTL_DAYS`.
"""

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase

from app.core.database import GEOCODE_SEARCH_CACHE
from app.repositories.base import without_id
from app.schemas.geo import GeocodeSearchCacheDocument


def normalise_query(query: str) -> str:
    return " ".join(query.split())


def search_cache_key(query: str, lang: str) -> str:
    return f"{lang}:{normalise_query(query).casefold()}"


class GeocodeSearchCacheRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[GEOCODE_SEARCH_CACHE]

    async def get(self, key: str) -> GeocodeSearchCacheDocument | None:
        doc = await self._collection.find_one({"_id": key})
        return (
            GeocodeSearchCacheDocument.model_validate(without_id(doc)) if doc is not None else None
        )

    async def put(self, key: str, entry: GeocodeSearchCacheDocument) -> None:
        await self._collection.replace_one({"_id": key}, entry.to_mongo(), upsert=True)
