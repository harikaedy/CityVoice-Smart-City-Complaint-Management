"""Dependency-injection providers. Tests override these via
`app.dependency_overrides[...]`."""

from typing import Annotated

from fastapi import Depends, Header, Request
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.config import Settings, get_settings
from app.core.database import MongoManager, mongo
from app.core.errors import ForbiddenError, InvalidIdempotencyKeyError, NotAuthenticatedError
from app.core.security import decode_session_token
from app.outbox.unit_of_work import MongoUnitOfWork, UnitOfWork
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.counter_repository import CounterRepository
from app.repositories.idempotency_repository import IdempotencyRepository
from app.repositories.outbox_repository import OutboxRepository
from app.repositories.user_repository import UserRepository
from app.schemas.idempotency import IDEMPOTENCY_KEY_HEADER, is_valid_idempotency_key
from app.schemas.user import CurrentUser
from app.services.auth_service import AuthService
from app.services.complaint_service import ComplaintService
from app.services.stats_service import StatsService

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


def get_complaint_service(db: DbDep, uow: UowDep, settings: SettingsDep) -> ComplaintService:
    return ComplaintService(
        complaints=ComplaintRepository(db),
        outbox=OutboxRepository(db),
        counters=CounterRepository(db),
        idempotency=IdempotencyRepository(db),
        uow=uow,
        settings=settings,
    )


def get_stats_service(db: DbDep) -> StatsService:
    return StatsService(ComplaintRepository(db))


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
