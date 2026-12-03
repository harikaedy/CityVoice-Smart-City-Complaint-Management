"""Public complaints list: query parameters and the safe-fields-only response.

Anyone can read this list (no sign-in), so the response never carries the
description, photo, owner or exact coordinates. Only the approximate area
and whether a point was shared are returned.
"""

from datetime import date
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain.enums import ComplaintStatus, Urgency
from app.domain.public_listing import RADIUS_CHOICES_KM
from app.domain.taxonomy import CATEGORIES
from app.schemas.common import CamelModel, UtcDatetime

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100
MAX_AREA_LENGTH = 100
DEFAULT_RADIUS_KM = 2
DEPARTMENTS: frozenset[str] = frozenset(CATEGORIES.values())


class PublicSort(StrEnum):
    NEWEST = "newest"
    OLDEST = "oldest"
    # Critical > High > Low, then newest first.
    URGENCY = "urgency"
    # New > In Progress > Resolved, then newest first.
    STATUS = "status"
    # Nearest first. Needs lat and lng.
    DISTANCE = "distance"


class PublicComplaintFilters(BaseModel):
    """Query parameters of `GET /api/v1/public/complaints`.

    `lat` + `lng` switch the list to near-me mode: only complaints filed with a
    point within `radiusKm` are returned. `from` / `to` are inclusive calendar
    dates, read in India Standard Time (the city's local day).
    """

    model_config = ConfigDict(populate_by_name=True)

    status: ComplaintStatus | None = None
    urgency: Urgency | None = None
    category: str | None = None
    department: str | None = None
    area: str | None = Field(default=None, max_length=MAX_AREA_LENGTH)
    from_: date | None = Field(default=None, alias="from")
    to: date | None = None
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    radius_km: int = Field(default=DEFAULT_RADIUS_KM, alias="radiusKm")
    sort: PublicSort = PublicSort.NEWEST
    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)
    offset: int = Field(default=0, ge=0)

    @field_validator("category")
    @classmethod
    def _known_category(cls, value: str | None) -> str | None:
        if value is not None and value not in CATEGORIES:
            raise ValueError(f"unknown category; expected one of: {', '.join(CATEGORIES)}")
        return value

    @field_validator("department")
    @classmethod
    def _known_department(cls, value: str | None) -> str | None:
        if value is not None and value not in DEPARTMENTS:
            raise ValueError("unknown department")
        return value

    @field_validator("area")
    @classmethod
    def _blank_area_is_none(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("radius_km")
    @classmethod
    def _known_radius(cls, value: int) -> int:
        if value not in RADIUS_CHOICES_KM:
            raise ValueError(f"radiusKm must be one of: {', '.join(map(str, RADIUS_CHOICES_KM))}")
        return value

    @model_validator(mode="after")
    def _consistent(self) -> "PublicComplaintFilters":
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat and lng must be sent together")
        if self.sort == PublicSort.DISTANCE and self.lat is None:
            raise ValueError("sort=distance needs lat and lng")
        if self.from_ and self.to and self.from_ > self.to:
            raise ValueError("from must not be after to")
        return self

    @property
    def is_near(self) -> bool:
        return self.lat is not None and self.lng is not None


class PublicComplaintRead(CamelModel):
    """One row of the public list. Never the description, photo, owner or point."""

    ticket_id: str
    category: str
    department: str
    urgency: Urgency
    status: ComplaintStatus
    # Readable "Locality, City" (best effort). None when it could not be resolved.
    area_name: str | None = None
    created_at: UtcDatetime
    # True when the complaint was filed with a point. The point itself is not sent.
    approx_location: bool
    # Set only in near-me mode: kilometres from the requested point.
    distance_km: float | None = None


