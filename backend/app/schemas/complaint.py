"""Complaint request/response schemas and the persisted document shape."""

from typing import Any
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain.enums import ComplaintStatus, TriageSource, Urgency
from app.domain.taxonomy import CATEGORIES
from app.schemas.common import CamelModel, UtcDatetime

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


class ComplaintCreate(CamelModel):
    """Body of `POST /api/v1/complaints`."""

    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(min_length=10, max_length=2000)
    location: str = Field(min_length=2, max_length=200)
    photo_url: str | None = Field(default=None, max_length=2048)

    @field_validator("photo_url", mode="before")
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


class ComplaintRead(CamelModel):
    """The public Complaint shape (API contract v1)."""

    ticket_id: str
    description: str
    location: str
    photo_url: str | None = None
    category: str
    department: str
    urgency: Urgency
    ai_summary: str
    status: ComplaintStatus
    status_history: list[StatusHistoryEntry]
    created_at: UtcDatetime
    updated_at: UtcDatetime
    triage: TriageState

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


class ComplaintFilters(BaseModel):
    """Query parameters of `GET /api/v1/complaints`."""

    status: ComplaintStatus | None = None
    urgency: Urgency | None = None
    category: str | None = None
    limit: int = Field(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE)
    offset: int = Field(default=0, ge=0)

    @field_validator("category")
    @classmethod
    def _known_category(cls, value: str | None) -> str | None:
        if value is not None and value not in CATEGORIES:
            raise ValueError(f"unknown category; expected one of: {', '.join(CATEGORIES)}")
        return value
