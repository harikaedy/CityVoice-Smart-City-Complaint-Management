"""Persistence for the `idempotency_keys` collection.

One record per `(ownerId, key)` (unique index), expired by a TTL index on
`createdAt`. The record is inserted FIRST in the create unit of work, so a
concurrent retry with the same key fails on the unique index before it can
write a second complaint, with or without transactions.
"""

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from app.core.database import IDEMPOTENCY_KEYS
from app.repositories.base import MongoSession, without_id
from app.schemas.idempotency import IdempotencyRecord


class IdempotencyKeyTakenError(Exception):
    """`(ownerId, key)` already exists: another request with this key won.

    Not a `PyMongoError`, so `with_transaction` aborts and re-raises it instead
    of retrying the unit of work.
    """


class IdempotencyRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[IDEMPOTENCY_KEYS]

    async def get(
        self, owner_id: str, key: str, session: MongoSession = None
    ) -> IdempotencyRecord | None:
        doc = await self._collection.find_one({"ownerId": owner_id, "key": key}, session=session)
        return IdempotencyRecord.model_validate(without_id(doc)) if doc is not None else None

    async def insert(self, record: IdempotencyRecord, session: MongoSession = None) -> None:
        """Raises `IdempotencyKeyTakenError` when the key is already recorded."""
        try:
            await self._collection.insert_one(record.to_mongo(), session=session)
        except DuplicateKeyError as exc:
            raise IdempotencyKeyTakenError(record.key) from exc

    async def delete(self, owner_id: str, key: str, session: MongoSession = None) -> None:
        await self._collection.delete_one({"ownerId": owner_id, "key": key}, session=session)
