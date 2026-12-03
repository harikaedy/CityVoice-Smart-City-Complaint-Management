"""Persistence for the `users` collection."""

from datetime import datetime

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.database import USERS
from app.domain.enums import Role
from app.repositories.base import Document, MongoSession
from app.schemas.user import UserDocument, UserLogin


class UserRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[USERS]

    @staticmethod
    def _to_model(doc: Document) -> UserDocument:
        data = {key: value for key, value in doc.items() if key != "_id"}
        return UserDocument.model_validate({**data, "id": str(doc["_id"])})

    async def get_by_id(self, user_id: str, session: MongoSession = None) -> UserDocument | None:
        try:
            oid = ObjectId(user_id)
        except (InvalidId, TypeError):
            return None
        doc = await self._collection.find_one({"_id": oid}, session=session)
        return self._to_model(doc) if doc is not None else None

    async def list_ids_by_role(self, role: Role, session: MongoSession = None) -> list[str]:
        """Ids of every user with `role` (e.g. the admins to notify)."""
        cursor = self._collection.find({"role": str(role)}, {"_id": 1}, session=session)
        return [str(doc["_id"]) async for doc in cursor]

    async def upsert_login(
        self,
        login: UserLogin,
        now: datetime,
        *,
        relink_email: bool,
        session: MongoSession = None,
    ) -> UserDocument:
        """Create or refresh the user keyed by `googleSub`, recording this login.

        `email` is unique too. If it already belongs to a user with another
        `googleSub`, then with `relink_email=True` (a Google-verified login)
        that user is re-keyed to this `googleSub`; otherwise (dev login) the
        existing user simply signs in, keeping its identity and profile.
        """
        profile = {
            "email": login.email,
            "name": login.name,
            "picture": login.picture,
            "role": str(login.role),
            "lastLoginAt": now,
        }
        try:
            doc = await self._collection.find_one_and_update(
                {"googleSub": login.google_sub},
                {
                    "$set": profile,
                    "$setOnInsert": {"googleSub": login.google_sub, "createdAt": now},
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
                session=session,
            )
        except DuplicateKeyError:
            update: Document
            if relink_email:
                update = {"$set": {**profile, "googleSub": login.google_sub}}
            else:
                update = {"$set": {"role": str(login.role), "lastLoginAt": now}}
            doc = await self._collection.find_one_and_update(
                {"email": login.email},
                update,
                return_document=ReturnDocument.AFTER,
                session=session,
            )
            if doc is None:  # the conflicting user vanished meanwhile; surface it
                raise
        return self._to_model(doc)
