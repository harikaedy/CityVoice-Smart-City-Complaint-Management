"""Dashboard statistics."""

from pydantic import BaseModel, Field

from app.schemas.common import CamelModel


class ComplaintCounts(BaseModel):
    """Raw aggregation result handed from the repository to the service."""

    total: int = 0
    by_status: dict[str, int] = Field(default_factory=dict)
    by_category: dict[str, int] = Field(default_factory=dict)
    critical_open: int = 0


class PublicCounts(BaseModel):
    """Raw aggregates for the public stats (no complaint content)."""

    total: int = 0
    resolved: int = 0
    avg_triage_ms: float | None = None


class PublicStatsRead(CamelModel):
    """`GET /api/v1/stats/public` → `{total, resolvedPercent, avgTriageSeconds}`."""

    total: int = Field(ge=0)
    resolved_percent: float = Field(ge=0, le=100)
    avg_triage_seconds: float | None = Field(default=None, ge=0)


class StatsRead(CamelModel):
    """`GET /api/v1/stats` → `{total, byStatus, byCategory, criticalOpen}`."""

    total: int = Field(ge=0)
    by_status: dict[str, int]
    by_category: dict[str, int]
    critical_open: int = Field(ge=0)
