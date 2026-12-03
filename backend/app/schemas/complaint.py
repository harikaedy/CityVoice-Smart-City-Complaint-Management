"""Complaint request/response schemas and the persisted document shape."""

from typing import Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain.enums import (
    OPEN_STATUS_FILTER,
    ComplaintSort,
    ComplaintStatus,
    LocationSource,
    TriageSource,
    Urgency,
)
from app.domain.taxonomy import CATEGORIES
from app.schemas.common import CamelModel, UtcDatetime

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100
PREVIEW_ID_PATTERN = r"^[A-Za-z0-9_-]{8,64}$"
MAX_SEARCH_LENGTH = 100


class Coordinates(CamelModel):
    """A WGS84 point: `{lat, lng}`."""

    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)


PHOTO_PUBLIC_ID_PATTERN = r"^[A-Za-z0-9_/-]{1,200}$"


class ComplaintPhoto(CamelModel):
    """An attached upload: `{url, publicId, width, height}` (Cloudinary)."""

    url: str
    public_id: str
    width: int = Field(ge=1)
    height: int = Field(ge=1)


class ComplaintCreate(CamelModel):
    """Body of `POST /api/v1/complaints`."""

    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(min_length=10, max_length=2000)
    location: str = Field(min_length=2, max_length=200)
    photo_url: str | None = Field(default=None, max_length=2048)
    # An upload of this user from POST /media/complaint-photo, attached once.
    photo_public_id: str | None = Field(default=None, pattern=PHOTO_PUBLIC_ID_PATTERN)
    # A stored AI preview to reuse (only if its description hash matches).
    # The client never sends triage results itself.
    preview_id: str | None = Field(default=None, pattern=PREVIEW_ID_PATTERN)
    coordinates: Coordinates | None = None
    location_source: LocationSource | None = None

    @field_validator("preview_id", mode="before")
    @classmethod
    def _blank_preview_is_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("photo_url", "photo_public_id", mode="before")
    @classmethod
    def _blank_photo_is_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("photo_url")
    @classmethod
    def _http_url_only(cls, value: str | None) -> str | None:
        if value is None:
            return None
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("photoUrl must be an absolute http(s) URL")
        return value


class StatusHistoryEntry(CamelModel):
    status: ComplaintStatus
    at: UtcDatetime


class TriageState(CamelModel):
    """Triage provenance: `{source, provider, pending, attempts, updatedAt}`.

    `provider` names the AI provider that produced the result ("mistral",
    "groq", ...); it is None for fallback results and for older documents.
    `pending` is true while a fallback result awaits deferred AI re-triage;
    `attempts` counts the deferred re-triage attempts made so far.
    """

    source: TriageSource
    provider: str | None = None
    pending: bool = False
    attempts: int = Field(default=0, ge=0)
    updated_at: UtcDatetime
    # How long the AI took to classify it (ms), for the public stats. A reused
    # preview keeps the preview's latency. None for older documents.
    latency_ms: int | None = Field(default=None, ge=0)


class ComplaintRead(CamelModel):
    """The public Complaint shape (API contract v1)."""

    ticket_id: str
    description: str
    location: str
    photo_url: str | None = None
    # The uploaded image (Cloudinary). Null when none, and for older documents.
    # Returned to the owner and admins only; never on the public share view.
    photo: ComplaintPhoto | None = None
    category: str
    department: str
    urgency: Urgency
    ai_summary: str
    status: ComplaintStatus
    status_history: list[StatusHistoryEntry]
    created_at: UtcDatetime
    updated_at: UtcDatetime
    triage: TriageState
    # Null for complaints filed without a point (and for older documents).
    coordinates: Coordinates | None = None
    location_source: LocationSource | None = None

    @model_validator(mode="before")
    @classmethod
    def _default_triage(cls, data: Any) -> Any:
        """Documents written before triage provenance existed (and seed data)
        read as a settled AI triage stamped at creation time."""
        if isinstance(data, dict) and data.get("triage") is None:
            created_at = data.get("createdAt", data.get("created_at"))
            if created_at is not None:
                return {
                    **data,
                    "triage": {
                        "source": "ai",
                        "pending": False,
                        "attempts": 0,
                        "updatedAt": created_at,
                    },
                }
        return data


class ComplaintDocument(ComplaintRead):
    """What is stored in the `complaints` collection (superset of the API shape)."""

    version: int = Field(default=1, ge=1)
    seed: bool = False
    # Internal ownership fields; never part of the API response. Seed data has
    # no owner, so only admins can see it.
    owner_id: str | None = None
    owner_email: str | None = None
    # Greeting in the status email ("Hello {ownerName},"). None for older documents.
    owner_name: str | None = None
    # Readable "Locality, City" resolved from `coordinates` (best effort).
    # Internal; shown only on the public share view.
    area_name: str | None = None

    def to_read(self) -> ComplaintRead:
        return ComplaintRead.model_validate(self.model_dump())


class StatusUpdate(CamelModel):
    """Body of `PATCH /api/v1/complaints/{ticketId}`."""

    status: ComplaintStatus
    expected_version: int | None = Field(
        default=None,
        ge=1,
        description="Optional optimistic-concurrency guard; 409 VERSION_CONFLICT on mismatch.",
    )


class PageParams(BaseModel):
    """`limit` / `offset` query parameters (e.g. `GET /api/v1/me/complaints`)."""

    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)
    offset: int = Field(default=0, ge=0)


class MyComplaintsParams(PageParams):
    """Query parameters of `GET /api/v1/me/complaints`.

    `status` is one of the statuses, or `Open` (= New or In Progress) for the
    "Open" chip in Mine.
    """

    status: ComplaintStatus | Literal["Open"] | None = None

    @property
    def statuses(self) -> list[ComplaintStatus] | None:
        if self.status is None:
            return None
        if self.status == OPEN_STATUS_FILTER:
            return [ComplaintStatus.NEW, ComplaintStatus.IN_PROGRESS]
        return [ComplaintStatus(self.status)]


class ComplaintFilters(BaseModel):
    """Query parameters of `GET /api/v1/complaints`."""

    status: ComplaintStatus | None = None
    urgency: Urgency | None = None
    category: str | None = None
    # Ticket ID (exact or prefix, case-insensitive), or case-insensitive text
    # in the AI summary or the location.
    q: str | None = Field(default=None, max_length=MAX_SEARCH_LENGTH)
    sort: ComplaintSort = ComplaintSort.NEWEST
    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)
    offset: int = Field(default=0, ge=0)

    @field_validator("category")
    @classmethod
    def _known_category(cls, value: str | None) -> str | None:
        if value is not None and value not in CATEGORIES:
            raise ValueError(f"unknown category; expected one of: {', '.join(CATEGORIES)}")
        return value

    @field_validator("q")
    @classmethod
    def _blank_query_is_none(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None
