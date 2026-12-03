"""Persistence for the `geocode_cache` collection.

Keyed by `_id` = coordinates rounded to 4 decimals (about 11 m), so nearby
lookups share one Nominatim call. A TTL index on `createdAt` keeps entries for
`GEOCODE_CACHE_TTL_DAYS`.
"""

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase

from app.core.database import GEOCODE_CACHE
from app.repositories.base import without_id
from app.schemas.geo import GeocodeCacheDocument


def cache_key(lat: float, lng: float) -> str:
    # `+ 0.0` turns -0.0 into 0.0 so both spell the same key.
    return f"{round(lat, 4) + 0.0:.4f},{round(lng, 4) + 0.0:.4f}"


class GeocodeCacheRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[GEOCODE_CACHE]

    async def get(self, key: str) -> GeocodeCacheDocument | None:
        doc = await self._collection.find_one({"_id": key})
        return GeocodeCacheDocument.model_validate(without_id(doc)) if doc is not None else None

    async def put(self, key: str, entry: GeocodeCacheDocument) -> None:
        await self._collection.replace_one({"_id": key}, entry.to_mongo(), upsert=True)
