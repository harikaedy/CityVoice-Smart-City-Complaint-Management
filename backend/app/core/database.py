"""MongoDB client lifecycle, capability detection and index management.

One `AsyncIOMotorClient` per process (it is itself a connection pool). The
API and the standalone outbox worker both go through `mongo`.
"""

import asyncio
import logging
from typing import Any

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import OperationFailure, PyMongoError

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

# Collection names (repositories import these; core never imports repositories).
COMPLAINTS = "complaints"
OUTBOX = "outbox"
AUDIT_LOG = "audit_log"
COUNTERS = "counters"
USERS = "users"
IDEMPOTENCY_KEYS = "idempotency_keys"

PROCESSED_OUTBOX_TTL_SECONDS = 7 * 24 * 60 * 60
IDEMPOTENCY_TTL_INDEX = "ttl_createdAt"
# Server codes when an index exists with the same name/keys but other options.
_INDEX_OPTIONS_CONFLICT_CODES = frozenset({85, 86})

INDEXES: dict[str, list[IndexModel]] = {
    COMPLAINTS: [
        IndexModel([("ticketId", ASCENDING)], name="uniq_ticketId", unique=True),
        IndexModel([("status", ASCENDING), ("createdAt", DESCENDING)], name="status_createdAt"),
        IndexModel(
            [("category", ASCENDING), ("createdAt", DESCENDING)], name="category_createdAt"
        ),
        IndexModel([("urgency", ASCENDING), ("createdAt", DESCENDING)], name="urgency_createdAt"),
        IndexModel([("createdAt", DESCENDING)], name="createdAt_desc"),
        # "My complaints" (GET /me/complaints), newest first.
        IndexModel([("ownerId", ASCENDING), ("createdAt", DESCENDING)], name="ownerId_createdAt"),
    ],
    USERS: [
        IndexModel([("googleSub", ASCENDING)], name="uniq_googleSub", unique=True),
        IndexModel([("email", ASCENDING)], name="uniq_email", unique=True),
    ],
    OUTBOX: [
        IndexModel([("status", ASCENDING), ("nextAttemptAt", ASCENDING)], name="status_nextAttemptAt"),
        IndexModel([("lockedUntil", ASCENDING)], name="lockedUntil"),
        IndexModel([("eventId", ASCENDING)], name="uniq_eventId", unique=True),
        # Only processed events carry `processedAt`, so pending/dead never expire.
        IndexModel(
            [("processedAt", ASCENDING)],
            name="ttl_processedAt",
            expireAfterSeconds=PROCESSED_OUTBOX_TTL_SECONDS,
        ),
    ],
    AUDIT_LOG: [
        IndexModel([("eventId", ASCENDING)], name="uniq_eventId", unique=True),
        IndexModel(
            [("aggregateId", ASCENDING), ("occurredAt", ASCENDING)], name="aggregateId_occurredAt"
        ),
    ],
    # `counters` is keyed by `_id` (the sequence name); no extra index needed.
    # `idempotency_keys` depends on settings (TTL); see `_idempotency_indexes`.
}


def _idempotency_indexes(settings: Settings) -> list[IndexModel]:
    return [
        IndexModel(
            [("ownerId", ASCENDING), ("key", ASCENDING)], name="uniq_ownerId_key", unique=True
        ),
        IndexModel(
            [("createdAt", ASCENDING)],
            name=IDEMPOTENCY_TTL_INDEX,
            expireAfterSeconds=settings.idempotency_ttl_hours * 3600,
        ),
    ]


async def supports_transactions(db: AsyncIOMotorDatabase) -> bool:
    """True when the deployment is a replica set member or a mongos router.

    Multi-document transactions are unavailable on a standalone mongod.
    """
    hello: dict[str, Any] = await db.command("hello")
    is_replica_set = bool(hello.get("setName"))
    is_mongos = hello.get("msg") == "isdbgrid"
    has_sessions = hello.get("logicalSessionTimeoutMinutes") is not None
    return (is_replica_set or is_mongos) and has_sessions


async def ensure_indexes(db: AsyncIOMotorDatabase, settings: Settings | None = None) -> None:
    """Create all indexes. Idempotent: existing identical indexes are a no-op."""
    settings = settings or get_settings()
    for collection, models in INDEXES.items():
        try:
            await db[collection].create_indexes(models)
        except PyMongoError as exc:
            logger.error("index creation failed collection=%s error=%s", collection, exc)
            raise
    await _ensure_idempotency_indexes(db, settings)


async def _ensure_idempotency_indexes(db: AsyncIOMotorDatabase, settings: Settings) -> None:
    models = _idempotency_indexes(settings)
    try:
        await db[IDEMPOTENCY_KEYS].create_indexes(models)
        return
    except OperationFailure as exc:
        if exc.code not in _INDEX_OPTIONS_CONFLICT_CODES:
            logger.error("index creation failed collection=%s error=%s", IDEMPOTENCY_KEYS, exc)
            raise
    # IDEMPOTENCY_TTL_HOURS changed since the TTL index was built: update it in
    # place instead of failing startup.
    ttl_seconds = settings.idempotency_ttl_hours * 3600
    await db.command(
        "collMod",
        IDEMPOTENCY_KEYS,
        index={"name": IDEMPOTENCY_TTL_INDEX, "expireAfterSeconds": ttl_seconds},
    )
    await db[IDEMPOTENCY_KEYS].create_indexes(models)
    logger.info("idempotency TTL index updated expire_after_seconds=%d", ttl_seconds)


class MongoManager:
    """Owns the Motor client and the capability flags detected at startup."""

    def __init__(self) -> None:
        self._client: AsyncIOMotorClient | None = None
        self._db: AsyncIOMotorDatabase | None = None
        self._settings: Settings | None = None
        self._transactions_supported: bool = False
        self._initialized: bool = False
        self._init_lock = asyncio.Lock()

    @property
    def client(self) -> AsyncIOMotorClient:
        if self._client is None:
            raise RuntimeError("MongoDB client is not connected; call connect() first")
        return self._client

    @property
    def database(self) -> AsyncIOMotorDatabase:
        if self._db is None:
            raise RuntimeError("MongoDB client is not connected; call connect() first")
        return self._db

    @property
    def transactions_supported(self) -> bool:
        return self._transactions_supported

    @property
    def initialized(self) -> bool:
        return self._initialized

    async def connect(self, settings: Settings) -> None:
        if self._client is not None:
            return
        # Motor connects lazily; this does no network I/O yet.
        self._client = AsyncIOMotorClient(
            settings.mongodb_uri,
            tz_aware=True,
            uuidRepresentation="standard",
            serverSelectionTimeoutMS=settings.mongo_server_selection_timeout_ms,
            appname="cityvoice",
        )
        self._db = self._client[settings.db_name]
        self._settings = settings
        logger.info("mongo client created db=%s", settings.db_name)

    async def initialize(self) -> bool:
        """Detect transaction support and ensure indexes, once.

        Never raises: if the database is unreachable the app still starts
        (liveness stays green, readiness reports 503) and the next readiness
        probe retries initialisation.
        """
        if self._initialized:
            return True
        async with self._init_lock:
            if self._initialized:
                return True
            try:
                db = self.database
                self._transactions_supported = await supports_transactions(db)
                await ensure_indexes(db, self._settings)
            except PyMongoError as exc:
                logger.error("mongo initialisation failed, will retry on readiness: %s", exc)
                return False
            self._initialized = True
            logger.info(
                "mongo initialised transactions_supported=%s", self._transactions_supported
            )
            return True

    async def ping(self) -> None:
        await self.database.command("ping")

    async def close(self) -> None:
        if self._client is not None:
            self._client.close()
            logger.info("mongo client closed")
        self._client = None
        self._db = None
        self._settings = None
        self._initialized = False
        self._transactions_supported = False


mongo = MongoManager()


def get_database() -> AsyncIOMotorDatabase:
    return mongo.database
