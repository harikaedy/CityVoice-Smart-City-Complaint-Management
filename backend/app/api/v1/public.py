"""Public complaints list: no sign-in, safe fields only (see PublicComplaintRead)."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import ComplaintServiceDep
from app.schemas.common import ErrorResponse, Page
from app.schemas.public_complaint import PublicComplaintFilters, PublicComplaintRead

router = APIRouter(prefix="/public", tags=["public"])


@router.get(
    "/complaints",
    response_model=Page[PublicComplaintRead],
    responses={422: {"model": ErrorResponse, "description": "Invalid filter, or lat/lng sent alone"}},
    summary="Public complaints list (no sign-in): filters, sort, near-me radius. Safe fields only.",
)
async def list_public_complaints(
    filters: Annotated[PublicComplaintFilters, Query()],
    service: ComplaintServiceDep,
) -> Page[PublicComplaintRead]:
    return await service.list_public(filters)
