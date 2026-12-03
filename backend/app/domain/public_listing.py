"""Pure helpers for the public complaints list: near-me distance and sort keys.

No I/O here, so the rules (distance, ranks, ordering) are unit-tested directly.
"""

import math
from collections.abc import Sequence
from typing import Any

from app.domain.enums import ComplaintStatus, Urgency

EARTH_RADIUS_KM = 6371.0088
# One degree of latitude is about 111.32 km everywhere.
KM_PER_DEGREE_LAT = 111.32
RADIUS_CHOICES_KM: tuple[int, ...] = (1, 2, 5, 10)

_URGENCY_ORDER: dict[str, int] = {
    str(Urgency.CRITICAL): 0,
    str(Urgency.HIGH): 1,
    str(Urgency.LOW): 2,
}
_STATUS_ORDER: dict[str, int] = {
    str(ComplaintStatus.NEW): 0,
    str(ComplaintStatus.IN_PROGRESS): 1,
    str(ComplaintStatus.RESOLVED): 2,
}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two WGS84 points, in kilometres."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = phi2 - phi1
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def bounding_box(lat: float, lng: float, radius_km: float) -> tuple[float, float, float, float]:
    """(min_lat, max_lat, min_lng, max_lng) that encloses the circle.

    A cheap database prefilter. The exact circle check is `haversine_km`, applied
    afterwards, so the box only has to be a superset of the circle.
    """
    d_lat = radius_km / KM_PER_DEGREE_LAT
    # Longitude degrees shrink towards the poles; clamp so the box stays finite.
    cos_lat = max(math.cos(math.radians(lat)), 0.01)
    d_lng = radius_km / (KM_PER_DEGREE_LAT * cos_lat)
    return (
        max(-90.0, lat - d_lat),
        min(90.0, lat + d_lat),
        max(-180.0, lng - d_lng),
        min(180.0, lng + d_lng),
    )


def urgency_rank(urgency: str) -> int:
    """Critical < High < Low; anything unexpected sorts last."""
    return _URGENCY_ORDER.get(urgency, len(_URGENCY_ORDER))


def status_rank(status: str) -> int:
    """New < In Progress < Resolved; anything unexpected sorts last."""
    return _STATUS_ORDER.get(status, len(_STATUS_ORDER))


def sort_rows(rows: Sequence[dict[str, Any]], sort: str) -> list[dict[str, Any]]:
    """Order in-memory rows for the near-me list.

    Each row carries `createdAt` (aware datetime) and, for near lists, `distanceKm`.
    Ties always fall back to newest first, then ticket ID, so pages are stable.
    """

    def key(row: dict[str, Any]) -> tuple[Any, ...]:
        ts = row["createdAt"].timestamp()
        newest_first = -ts  # ascending sort on this = newest first
        ticket = row["ticketId"]
        if sort == "oldest":
            return (ts, ticket)
        if sort == "urgency":
            return (urgency_rank(row["urgency"]), newest_first, ticket)
        if sort == "status":
            return (status_rank(row["status"]), newest_first, ticket)
        if sort == "distance":
            return (row["distanceKm"], newest_first, ticket)
        return (newest_first, ticket)

    return sorted(rows, key=key)
