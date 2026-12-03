"""Complaint endpoints. Routes only translate HTTP <-> service calls.

Authorization: creating and tracking need a session; listing and status
changes are admin-only. The owner-or-admin rule for reading one complaint
lives in `ComplaintService.get`.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status

from app.api.deps import (
    AdminUserDep,
    ComplaintServiceDep,
    CurrentUserDep,
    IdempotencyKeyDep,
    require_admin,
)
from app.schemas.common import ErrorResponse, Page
from app.schemas.complaint import ComplaintCreate, ComplaintFilters, ComplaintRead, StatusUpdate
from app.schemas.idempotency import IDEMPOTENT_REPLAYED_HEADER

router = APIRouter(prefix="/complaints", tags=["complaints"])

TicketId = Annotated[str, Path(min_length=1, max_length=32, examples=["CV-1001"])]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Complaint not found"}}
_UNAUTHENTICATED = {401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"}}
_ADMIN_ONLY = {
    **_UNAUTHENTICATED,
    403: {"model": ErrorResponse, "description": "FORBIDDEN (admin only)"},
}


@router.post(
    "",
    response_model=ComplaintRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        **_UNAUTHENTICATED,
        200: {
            "model": ComplaintRead,
            "description": "Replay of an earlier submission with the same Idempotency-Key "
            f"(header `{IDEMPOTENT_REPLAYED_HEADER}: true`)",
        },
        409: {
            "model": ErrorResponse,
            "description": "IDEMPOTENCY_KEY_REUSED (same key, different body)",
        },
        422: {"description": "Invalid body, or INVALID_IDEMPOTENCY_KEY"},
    },
    summary="Submit a complaint (AI-triaged, optionally idempotent)",
)
async def create_complaint(
    payload: ComplaintCreate,
    user: CurrentUserDep,
    service: ComplaintServiceDep,
    idempotency_key: IdempotencyKeyDep,
    response: Response,
) -> ComplaintRead:
    outcome = await service.create(payload, owner=user, idempotency_key=idempotency_key)
    if outcome.replayed:
        response.status_code = status.HTTP_200_OK
        response.headers[IDEMPOTENT_REPLAYED_HEADER] = "true"
    return outcome.complaint


@router.get(
    "",
    response_model=Page[ComplaintRead],
    responses=_ADMIN_ONLY,
    dependencies=[Depends(require_admin)],
    summary="List complaints, newest first (admin)",
)
async def list_complaints(
    filters: Annotated[ComplaintFilters, Query()],
    service: ComplaintServiceDep,
) -> Page[ComplaintRead]:
    return await service.list(filters)


@router.get(
    "/{ticket_id}",
    response_model=ComplaintRead,
    responses={**_UNAUTHENTICATED, **_NOT_FOUND},
    summary="Get one complaint by ticket ID (owner or admin)",
)
async def get_complaint(
    ticket_id: TicketId, user: CurrentUserDep, service: ComplaintServiceDep
) -> ComplaintRead:
    return await service.get(ticket_id, viewer=user)


@router.patch(
    "/{ticket_id}",
    response_model=ComplaintRead,
    responses={
        **_ADMIN_ONLY,
        **_NOT_FOUND,
        409: {
            "model": ErrorResponse,
            "description": "INVALID_STATUS_TRANSITION or VERSION_CONFLICT",
        },
    },
    summary="Change a complaint's status (admin)",
)
async def update_complaint_status(
    ticket_id: TicketId,
    payload: StatusUpdate,
    service: ComplaintServiceDep,
    admin: AdminUserDep,
) -> ComplaintRead:
    # The admin is passed on so the status email can name who made the change.
    return await service.change_status(ticket_id, payload, actor=admin)
