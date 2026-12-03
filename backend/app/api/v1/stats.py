"""Dashboard statistics endpoint (admin only)."""

from fastapi import APIRouter, Depends

from app.api.deps import StatsServiceDep, require_admin
from app.schemas.common import ErrorResponse
from app.schemas.stats import StatsRead

router = APIRouter(prefix="/stats", tags=["stats"])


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
