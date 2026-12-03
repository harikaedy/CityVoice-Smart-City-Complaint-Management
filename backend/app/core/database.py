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
RATE_LIMITS = "rate_limits"
TRIAGE_PREVIEWS = "triage_previews"
GEOCODE_CACHE = "geocode_cache"
GEOCODE_SEARCH_CACHE = "geocode_search_cache"
NOTIFICATIONS = "notifications"
SHARE_LINKS = "share_links"
MEDIA_UPLOADS = "media_uploads"
EMAIL_DELIVERIES = "email_deliveries"

PROCESSED_OUTBOX_TTL_SECONDS = 7 * 24 * 60 * 60
# Name of the settings-driven TTL index on `createdAt` (idempotency keys,
# previews, geocode cache, notifications).
CREATED_AT_TTL_INDEX = "ttl_createdAt"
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
    # Rate-limit counters are keyed by `_id` (bucket:scope:id:window) and expire
    # at the end of their window.
    RATE_LIMITS: [
        IndexModel([("expiresAt", ASCENDING)], name="ttl_expiresAt", expireAfterSeconds=0),
    ],
    SHARE_LINKS: [
        IndexModel([("token", ASCENDING)], name="uniq_token", unique=True),
        IndexModel([("ticketId", ASCENDING), ("revoked", ASCENDING)], name="ticketId_revoked"),
    ],
    # Photo uploads (`_id` = Cloudinary publicId). `expireAt` is set only while
    # the upload is unused and removed when a complaint attaches it, so the TTL
    # never touches a photo that is in use. See MediaRepository.
    MEDIA_UPLOADS: [
        IndexModel([("expireAt", ASCENDING)], name="ttl_expireAt", expireAfterSeconds=0),
    ],
    # `email_deliveries` is keyed by `_id` = "<eventId>:<recipient>" (no extra index).
    # `counters` is keyed by `_id` (the sequence name); no extra index needed.
    # `geocode_cache` is keyed by `_id` (rounded "lat,lng").
    # Collections with a settings-driven TTL: see `_settings_indexes`.
}


def _created_at_ttl(seconds: int) -> IndexModel:
    return IndexModel(
        [("createdAt", ASCENDING)], name=CREATED_AT_TTL_INDEX, expireAfterSeconds=seconds
    )


def _idempotency_indexes(settings: Settings) -> list[IndexModel]:
    return [
        IndexModel(
            [("ownerId", ASCENDING), ("key", ASCENDING)], name="uniq_ownerId_key", unique=True
        ),
        _created_at_ttl(settings.idempotency_ttl_hours * 3600),
    ]


def _settings_indexes(settings: Settings) -> dict[str, tuple[list[IndexModel], int]]:
    """Collections whose TTL comes from settings: (indexes, ttl seconds)."""
    preview_ttl = settings.triage_preview_ttl_minutes * 60
    geocode_ttl = settings.geocode_cache_ttl_days * 86400
    notification_ttl = settings.notification_ttl_days * 86400
    idempotency_ttl = settings.idempotency_ttl_hours * 3600
    return {
        IDEMPOTENCY_KEYS: (_idempotency_indexes(settings), idempotency_ttl),
        TRIAGE_PREVIEWS: (
            [
                IndexModel([("previewId", ASCENDING)], name="uniq_previewId", unique=True),
                IndexModel(
                    [("descriptionHash", ASCENDING), ("createdAt", DESCENDING)],
                    name="descriptionHash_createdAt",
                ),
                _created_at_ttl(preview_ttl),
            ],
            preview_ttl,
        ),
        GEOCODE_CACHE: ([_created_at_ttl(geocode_ttl)], geocode_ttl),
        GEOCODE_SEARCH_CACHE: ([_created_at_ttl(geocode_ttl)], geocode_ttl),
        NOTIFICATIONS: (
            [
                # Idempotency: one notification per (event, recipient).
                IndexModel(
                    [("eventId", ASCENDING), ("userId", ASCENDING)],
                    name="uniq_eventId_userId",
                    unique=True,
                ),
                IndexModel(
                    [("userId", ASCENDING), ("readAt", ASCENDING), ("createdAt", DESCENDING)],
                    name="userId_readAt_createdAt",
                ),
                _created_at_ttl(notification_ttl),
            ],
            notification_ttl,
        ),
    }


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
    for collection, (models, ttl_seconds) in _settings_indexes(settings).items():
        await _ensure_ttl_indexes(db, collection, models, ttl_seconds)


async def _ensure_ttl_indexes(
    db: AsyncIOMotorDatabase, collection: str, models: list[IndexModel], ttl_seconds: int
) -> None:
    try:
        await db[collection].create_indexes(models)
        return
    except OperationFailure as exc:
        if exc.code not in _INDEX_OPTIONS_CONFLICT_CODES:
            logger.error("index creation failed collection=%s error=%s", collection, exc)
            raise
    # The TTL setting changed since the index was built: update it in place
    # instead of failing startup.
    await db.command(
        "collMod",
        collection,
        index={"name": CREATED_AT_TTL_INDEX, "expireAfterSeconds": ttl_seconds},
    )
    await db[collection].create_indexes(models)
    logger.info(
        "TTL index updated collection=%s expire_after_seconds=%d", collection, ttl_seconds
    )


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
