"""Dashboard statistics."""

from pydantic import BaseModel, Field

from app.schemas.common import CamelModel


class ComplaintCounts(BaseModel):
    """Raw aggregation result handed from the repository to the service."""

    total: int = 0
    by_status: dict[str, int] = Field(default_factory=dict)
    by_category: dict[str, int] = Field(default_factory=dict)
    critical_open: int = 0


class StatsRead(CamelModel):
    """`GET /api/v1/stats` → `{total, byStatus, byCategory, criticalOpen}`."""

    total: int = Field(ge=0)
    by_status: dict[str, int]
    by_category: dict[str, int]
    critical_open: int = Field(ge=0)
