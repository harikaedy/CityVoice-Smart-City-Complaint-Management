"""Dashboard statistics endpoint."""

from fastapi import APIRouter

from app.api.deps import StatsServiceDep
from app.schemas.stats import StatsRead

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("", response_model=StatsRead, summary="Dashboard KPIs")
async def get_stats(service: StatsServiceDep) -> StatsRead:
    return await service.get_stats()
