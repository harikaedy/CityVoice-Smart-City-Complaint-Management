"""Dashboard KPIs."""

from app.domain.enums import ComplaintStatus
from app.repositories.complaint_repository import ComplaintRepository
from app.schemas.stats import StatsRead


class StatsService:
    def __init__(self, complaints: ComplaintRepository) -> None:
        self._complaints = complaints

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
