"""Dependency-injection providers. Tests override these via
`app.dependency_overrides[...]`."""

from typing import Annotated

from fastapi import Depends, Header, Request
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.config import Settings, get_settings
from app.core.database import MongoManager, mongo
from app.core.device import device_id_of
from app.core.errors import ForbiddenError, InvalidIdempotencyKeyError, NotAuthenticatedError
from app.core.security import decode_session_token
from app.outbox.unit_of_work import MongoUnitOfWork, UnitOfWork
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.counter_repository import CounterRepository
from app.repositories.geocode_cache_repository import GeocodeCacheRepository
from app.repositories.geocode_search_cache_repository import GeocodeSearchCacheRepository
from app.repositories.idempotency_repository import IdempotencyRepository
from app.repositories.media_repository import MediaRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.outbox_repository import OutboxRepository
from app.repositories.rate_limit_repository import RateLimitRepository
from app.repositories.share_link_repository import ShareLinkRepository
from app.repositories.triage_preview_repository import TriagePreviewRepository
from app.repositories.user_repository import UserRepository
from app.schemas.idempotency import IDEMPOTENCY_KEY_HEADER, is_valid_idempotency_key
from app.schemas.user import CurrentUser
from app.services.auth_service import AuthService
from app.services.complaint_service import ComplaintService
from app.services.geo_service import Geocoder, GeoService, NominatimClient
from app.services.image_store import (
    CloudinaryImageStore,
    ImageStore,
    UnconfiguredImageStore,
    cloudinary_credentials,
)
from app.services.maps_link import MapsLinkResolver, RedirectFetch, make_httpx_redirect_fetch
from app.services.media_service import MediaService
from app.services.notification_service import NotificationService
from app.services.rate_limiter import RateBucket, RateLimiter
from app.services.share_service import ShareService
from app.services.stats_service import StatsService, public_stats_cache
from app.services.triage_preview_service import TriagePreviewService

SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_mongo() -> MongoManager:
    return mongo


MongoDep = Annotated[MongoManager, Depends(get_mongo)]


def get_db(manager: MongoDep) -> AsyncIOMotorDatabase:
    return manager.database


DbDep = Annotated[AsyncIOMotorDatabase, Depends(get_db)]


def get_uow(manager: MongoDep, settings: SettingsDep) -> UnitOfWork:
    return MongoUnitOfWork(
        manager.client,
        transactions_enabled=settings.mongo_use_transactions and manager.transactions_supported,
    )


UowDep = Annotated[UnitOfWork, Depends(get_uow)]


_nominatim: NominatimClient | None = None


def get_geocoder(settings: SettingsDep) -> Geocoder:
    """One Nominatim client per process, so its 1 request/second spacing is
    process-wide. Tests override this to stay offline."""
    global _nominatim
    if _nominatim is None:
        _nominatim = NominatimClient(settings)
    return _nominatim


GeocoderDep = Annotated[Geocoder, Depends(get_geocoder)]


def get_redirect_fetch(settings: SettingsDep) -> RedirectFetch:
    """Fetches one hop of a Maps short link. Tests override this to stay offline."""
    return make_httpx_redirect_fetch(
        settings.maps_link_timeout_seconds, settings.nominatim_user_agent
    )


RedirectFetchDep = Annotated[RedirectFetch, Depends(get_redirect_fetch)]


def get_geo_service(
    db: DbDep, geocoder: GeocoderDep, fetch: RedirectFetchDep, settings: SettingsDep
) -> GeoService:
    return GeoService(
        cache=GeocodeCacheRepository(db),
        geocoder=geocoder,
        resolver=MapsLinkResolver(
            fetch,
            max_redirects=settings.maps_link_max_redirects,
            timeout_seconds=settings.maps_link_timeout_seconds,
        ),
        search_cache=GeocodeSearchCacheRepository(db),
        search_limit=settings.geo_search_max_results,
    )


GeoServiceDep = Annotated[GeoService, Depends(get_geo_service)]


def get_rate_limiter(db: DbDep, settings: SettingsDep) -> RateLimiter:
    return RateLimiter.from_settings(RateLimitRepository(db), settings)


RateLimiterDep = Annotated[RateLimiter, Depends(get_rate_limiter)]


def get_complaint_service(
    db: DbDep, uow: UowDep, settings: SettingsDep, geo: GeoServiceDep
) -> ComplaintService:
    return ComplaintService(
        complaints=ComplaintRepository(db),
        outbox=OutboxRepository(db),
        counters=CounterRepository(db),
        idempotency=IdempotencyRepository(db),
        uow=uow,
        settings=settings,
        previews=TriagePreviewRepository(db),
        geo=geo,
        media=MediaRepository(db),
    )


def get_image_store(settings: SettingsDep) -> ImageStore:
    """Cloudinary when the three credentials are set, otherwise a store whose
    uploads answer 503 MEDIA_NOT_CONFIGURED. Tests override this to stay offline."""
    credentials = cloudinary_credentials(settings)
    if credentials is None:
        return UnconfiguredImageStore()
    return CloudinaryImageStore(credentials)


ImageStoreDep = Annotated[ImageStore, Depends(get_image_store)]


def get_media_service(db: DbDep, store: ImageStoreDep, settings: SettingsDep) -> MediaService:
    return MediaService(store=store, media=MediaRepository(db), settings=settings)


def get_stats_service(db: DbDep, settings: SettingsDep) -> StatsService:
    return StatsService(
        ComplaintRepository(db),
        public_cache=public_stats_cache,
        public_cache_seconds=settings.public_stats_cache_seconds,
    )


def get_triage_preview_service(
    db: DbDep, limiter: RateLimiterDep, settings: SettingsDep
) -> TriagePreviewService:
    return TriagePreviewService(
        previews=TriagePreviewRepository(db), limiter=limiter, settings=settings
    )


def get_share_service(db: DbDep) -> ShareService:
    return ShareService(complaints=ComplaintRepository(db), links=ShareLinkRepository(db))


def get_notification_service(db: DbDep) -> NotificationService:
    return NotificationService(NotificationRepository(db))


TriagePreviewServiceDep = Annotated[TriagePreviewService, Depends(get_triage_preview_service)]
ShareServiceDep = Annotated[ShareService, Depends(get_share_service)]
NotificationServiceDep = Annotated[NotificationService, Depends(get_notification_service)]


def get_device_id(request: Request) -> str:
    """The `cv_did` device id (the middleware issues one on the first request)."""
    return device_id_of(request)


DeviceIdDep = Annotated[str, Depends(get_device_id)]


def get_auth_service(db: DbDep, settings: SettingsDep) -> AuthService:
    return AuthService(users=UserRepository(db), settings=settings)


def get_idempotency_key(
    key: Annotated[
        str | None,
        Header(
            alias=IDEMPOTENCY_KEY_HEADER,
            description="Optional. 8-128 chars of [A-Za-z0-9_-]; reuse it when retrying "
            "the same submission to get the original complaint back.",
        ),
    ] = None,
) -> str | None:
    """The validated `Idempotency-Key` header, or None when absent.

    A malformed key is a 422 `INVALID_IDEMPOTENCY_KEY` (not FastAPI's default
    validation body) so clients can tell it apart from a bad complaint body.
    """
    if key is None:
        return None
    if not is_valid_idempotency_key(key):
        raise InvalidIdempotencyKeyError(
            f"{IDEMPOTENCY_KEY_HEADER} must be 8-128 characters of letters, digits, '_' or '-'"
        )
    return key


ComplaintServiceDep = Annotated[ComplaintService, Depends(get_complaint_service)]
MediaServiceDep = Annotated[MediaService, Depends(get_media_service)]
IdempotencyKeyDep = Annotated[str | None, Depends(get_idempotency_key)]
StatsServiceDep = Annotated[StatsService, Depends(get_stats_service)]
AuthServiceDep = Annotated[AuthService, Depends(get_auth_service)]


# --- Authentication / authorization -------------------------------------------------


async def get_current_user_optional(
    request: Request, settings: SettingsDep, auth: AuthServiceDep
) -> CurrentUser | None:
    """The signed-in user, or None when the session cookie is missing, invalid,
    expired, or points at a user that no longer exists."""
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    claims = decode_session_token(token, settings)
    if claims is None:
        return None
    return await auth.resolve_session_user(claims.sub)


OptionalUserDep = Annotated[CurrentUser | None, Depends(get_current_user_optional)]


async def get_current_user(user: OptionalUserDep) -> CurrentUser:
    if user is None:
        raise NotAuthenticatedError("Sign in to continue")
    return user


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]


async def require_admin(user: CurrentUserDep) -> CurrentUser:
    if not user.is_admin:
        raise ForbiddenError("Admin access required")
    return user


AdminUserDep = Annotated[CurrentUser, Depends(require_admin)]


# --- Rate limiting -------------------------------------------------------------------


async def limit_upload(limiter: RateLimiterDep, device_id: DeviceIdDep, user: CurrentUserDep) -> None:
    """Counts a photo upload against the signed-in user; 429 when over the daily limit."""
    await limiter.hit(RateBucket.UPLOAD, device_id=device_id, user_id=user.id)


async def limit_geo(limiter: RateLimiterDep, device_id: DeviceIdDep, user: OptionalUserDep) -> None:
    """Counts a geo request (per device, per user when signed in, global);
    429 `RATE_LIMITED` with `Retry-After` when over a limit."""
    await limiter.hit(RateBucket.GEO, device_id=device_id, user_id=user.id if user else None)
