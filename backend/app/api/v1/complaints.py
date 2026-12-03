"""Complaint endpoints. Routes only translate HTTP <-> service calls."""

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.api.deps import ComplaintServiceDep
from app.schemas.common import ErrorResponse, Page
from app.schemas.complaint import ComplaintCreate, ComplaintFilters, ComplaintRead, StatusUpdate

router = APIRouter(prefix="/complaints", tags=["complaints"])

TicketId = Annotated[str, Path(min_length=1, max_length=32, examples=["CV-1001"])]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Complaint not found"}}


@router.post(
    "",
    response_model=ComplaintRead,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a complaint (AI-triaged)",
)
async def create_complaint(payload: ComplaintCreate, service: ComplaintServiceDep) -> ComplaintRead:
    return await service.create(payload)


@router.get(
    "",
    response_model=Page[ComplaintRead],
    summary="List complaints, newest first",
)
async def list_complaints(
    filters: Annotated[ComplaintFilters, Query()],
    service: ComplaintServiceDep,
) -> Page[ComplaintRead]:
    return await service.list(filters)


@router.get(
    "/{ticket_id}",
    response_model=ComplaintRead,
    responses=_NOT_FOUND,
    summary="Get one complaint by ticket ID",
)
async def get_complaint(ticket_id: TicketId, service: ComplaintServiceDep) -> ComplaintRead:
    return await service.get(ticket_id)


@router.patch(
    "/{ticket_id}",
    response_model=ComplaintRead,
    responses={
        **_NOT_FOUND,
        409: {
            "model": ErrorResponse,
            "description": "INVALID_STATUS_TRANSITION or VERSION_CONFLICT",
        },
    },
    summary="Change a complaint's status",
)
async def update_complaint_status(
    ticket_id: TicketId,
    payload: StatusUpdate,
    service: ComplaintServiceDep,
) -> ComplaintRead:
    return await service.change_status(ticket_id, payload)
