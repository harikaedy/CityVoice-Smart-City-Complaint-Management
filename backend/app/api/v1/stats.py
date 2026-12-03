"""Statistics: dashboard KPIs (admin) and aggregate-only public stats."""

from fastapi import APIRouter, Depends

from app.api.deps import StatsServiceDep, require_admin
from app.schemas.common import ErrorResponse
from app.schemas.stats import PublicStatsRead, StatsRead

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get(
    "/public",
    response_model=PublicStatsRead,
    summary="Live city stats for the signed-out home (no sign-in; cached 60 s)",
)
async def get_public_stats(service: StatsServiceDep) -> PublicStatsRead:
    return await service.get_public_stats()


@router.get(
    "",
    response_model=StatsRead,
    responses={
        401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"},
        403: {"model": ErrorResponse, "description": "FORBIDDEN (admin only)"},
    },
    dependencies=[Depends(require_admin)],
    summary="Dashboard KPIs (admin)",
)
async def get_stats(service: StatsServiceDep) -> StatsRead:
    return await service.get_stats()
