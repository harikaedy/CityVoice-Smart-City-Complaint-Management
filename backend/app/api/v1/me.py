"""Endpoints scoped to the signed-in caller."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import ComplaintServiceDep, CurrentUserDep
from app.schemas.common import ErrorResponse, Page
from app.schemas.complaint import ComplaintRead, MyComplaintsParams

router = APIRouter(prefix="/me", tags=["me"])


@router.get(
    "/complaints",
    response_model=Page[ComplaintRead],
    responses={401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"}},
    summary="My complaints, newest first (optional status filter; 'Open' = not resolved)",
)
async def list_my_complaints(
    page: Annotated[MyComplaintsParams, Query()],
    user: CurrentUserDep,
    service: ComplaintServiceDep,
) -> Page[ComplaintRead]:
    return await service.list_for_owner(user, page)
