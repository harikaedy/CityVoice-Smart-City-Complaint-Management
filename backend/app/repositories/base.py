"""Shared repository typing helpers."""

from typing import Any, TypeAlias

from motor.motor_asyncio import AsyncIOMotorClientSession

# Every repository method takes `session=None`; inside a unit of work the
# session binds the call to the surrounding transaction.
MongoSession: TypeAlias = AsyncIOMotorClientSession | None

Document: TypeAlias = dict[str, Any]


def without_id(doc: Document) -> Document:
    """Drop Mongo's `_id` before validating into a schema."""
    return {key: value for key, value in doc.items() if key != "_id"}
