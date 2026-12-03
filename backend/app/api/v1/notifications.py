"""The signed-in caller's in-app notifications (the bell)."""

from typing import Annotated

from fastapi import APIRouter, Path, Query, Response, status

from app.api.deps import CurrentUserDep, NotificationServiceDep
from app.schemas.common import ErrorResponse
from app.schemas.notification import (
    DEFAULT_NOTIFICATION_LIMIT,
    MAX_NOTIFICATION_LIMIT,
    NotificationList,
    UnreadCountRead,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])

_UNAUTHENTICATED = {401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"}}


@router.get(
    "",
    response_model=NotificationList,
    responses=_UNAUTHENTICATED,
    summary="My notifications: unread first, then newest",
)
async def list_notifications(
    user: CurrentUserDep,
    service: NotificationServiceDep,
    limit: Annotated[
        int, Query(ge=1, le=MAX_NOTIFICATION_LIMIT)
    ] = DEFAULT_NOTIFICATION_LIMIT,
) -> NotificationList:
    return await service.list(user, limit)


@router.get(
    "/unread-count",
    response_model=UnreadCountRead,
    responses=_UNAUTHENTICATED,
    summary="How many of my notifications are unread",
)
async def unread_count(user: CurrentUserDep, service: NotificationServiceDep) -> UnreadCountRead:
    return await service.unread_count(user)


@router.post(
    "/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_UNAUTHENTICATED,
    summary="Mark all my notifications read",
)
async def mark_all_read(user: CurrentUserDep, service: NotificationServiceDep) -> Response:
    await service.mark_all_read(user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{notification_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={
        **_UNAUTHENTICATED,
        404: {"model": ErrorResponse, "description": "Not found (or not yours)"},
    },
    summary="Mark one of my notifications read",
)
async def mark_read(
    notification_id: Annotated[str, Path(min_length=1, max_length=64)],
    user: CurrentUserDep,
    service: NotificationServiceDep,
) -> Response:
    await service.mark_read(user, notification_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
