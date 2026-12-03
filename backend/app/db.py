from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorCollection

from .config import settings

_client: AsyncIOMotorClient | None = None


def get_client() -> AsyncIOMotorClient:
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(settings.mongodb_uri)
    return _client


def get_db() -> AsyncIOMotorCollection:
    """Return the `complaints` collection (the app's single collection).

    Used as a FastAPI dependency so tests can override it with an
    in-memory mongomock collection.
    """
    return get_client()[settings.db_name]["complaints"]
