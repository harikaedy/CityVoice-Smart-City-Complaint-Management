"""Dashboard KPIs, and the aggregate-only public stats."""

import time
from collections.abc import Callable

from app.domain.enums import ComplaintStatus
from app.repositories.complaint_repository import ComplaintRepository
from app.schemas.stats import PublicCounts, PublicStatsRead, StatsRead


class PublicStatsCache:
    """Process-local cache for `GET /stats/public` (one value, short TTL).

    Every API process holds its own copy; at a 60 s TTL that's at most one
    aggregation per process per minute however many visitors arrive.
    """

    def __init__(self, monotonic: Callable[[], float] = time.monotonic) -> None:
        self._monotonic = monotonic
        self._value: PublicStatsRead | None = None
        self._expires_at = 0.0

    def get(self) -> PublicStatsRead | None:
        if self._value is not None and self._monotonic() < self._expires_at:
            return self._value
        return None

    def put(self, value: PublicStatsRead, ttl_seconds: float) -> None:
        self._value = value
        self._expires_at = self._monotonic() + ttl_seconds

    def clear(self) -> None:
        self._value = None
        self._expires_at = 0.0


public_stats_cache = PublicStatsCache()


def to_public_stats(counts: PublicCounts) -> PublicStatsRead:
    resolved_percent = round(counts.resolved * 100 / counts.total, 1) if counts.total else 0.0
    avg_seconds = (
        round(counts.avg_triage_ms / 1000, 2) if counts.avg_triage_ms is not None else None
    )
    return PublicStatsRead(
        total=counts.total, resolved_percent=resolved_percent, avg_triage_seconds=avg_seconds
    )


class StatsService:
    def __init__(
        self,
        complaints: ComplaintRepository,
        *,
        public_cache: PublicStatsCache | None = None,
        public_cache_seconds: float = 60.0,
    ) -> None:
        self._complaints = complaints
        self._public_cache = public_cache
        self._public_cache_seconds = public_cache_seconds

    async def get_stats(self) -> StatsRead:
        counts = await self._complaints.aggregate_counts()
        # Always expose every status, even at zero, so the UI can render them.
        by_status = {str(status): counts.by_status.get(str(status), 0) for status in ComplaintStatus}
        return StatsRead(
            total=counts.total,
            by_status=by_status,
            by_category=counts.by_category,
            critical_open=counts.critical_open,
        )

    async def get_public_stats(self) -> PublicStatsRead:
        """`{total, resolvedPercent, avgTriageSeconds}`: aggregates only."""
        if self._public_cache is not None:
            cached = self._public_cache.get()
            if cached is not None:
                return cached
        stats = to_public_stats(await self._complaints.aggregate_public_counts())
        if self._public_cache is not None and self._public_cache_seconds > 0:
            self._public_cache.put(stats, self._public_cache_seconds)
        return stats
