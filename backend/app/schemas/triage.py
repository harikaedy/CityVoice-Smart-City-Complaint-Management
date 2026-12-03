"""AI triage preview (`POST /api/v1/triage/preview`) and its stored form."""

import hashlib

from pydantic import ConfigDict, Field

from app.domain.enums import TriageSource, Urgency
from app.schemas.common import CamelModel, UtcDatetime

PREVIEW_MIN_LENGTH = 20
PREVIEW_MAX_LENGTH = 2000


def description_hash(description: str) -> str:
    """sha256 of the stripped description: what a preview and a submit must share."""
    return hashlib.sha256(description.strip().encode("utf-8")).hexdigest()


class TriagePreviewRequest(CamelModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(min_length=PREVIEW_MIN_LENGTH, max_length=PREVIEW_MAX_LENGTH)


class TriagePreviewRead(CamelModel):
    """`{previewId, category, department, urgency, summary, provider, source}`."""

    preview_id: str
    category: str
    department: str
    urgency: Urgency
    summary: str
    provider: str | None = None
    source: TriageSource


class StoredTriage(CamelModel):
    category: str
    department: str
    urgency: Urgency
    summary: str
    source: TriageSource
    provider: str | None = None
    latency_ms: int | None = Field(default=None, ge=0)


class TriagePreviewDocument(CamelModel):
    """A document in `triage_previews` (TTL on `createdAt`)."""

    preview_id: str
    description_hash: str
    triage: StoredTriage
    created_at: UtcDatetime

    def to_read(self) -> TriagePreviewRead:
        return TriagePreviewRead(
            preview_id=self.preview_id,
            category=self.triage.category,
            department=self.triage.department,
            urgency=self.triage.urgency,
            summary=self.triage.summary,
            provider=self.triage.provider,
            source=self.triage.source,
        )
