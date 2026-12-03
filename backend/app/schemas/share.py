"""Share links: the owner's token and the limited public view."""

from pydantic import ConfigDict

from app.domain.enums import ComplaintStatus, Urgency
from app.schemas.common import CamelModel, UtcDatetime
from app.schemas.complaint import StatusHistoryEntry


class ShareLinkDocument(CamelModel):
    """A document in `share_links` (unique `token`)."""

    token: str
    ticket_id: str
    owner_id: str
    revoked: bool = False
    created_at: UtcDatetime
    revoked_at: UtcDatetime | None = None


class ShareLinkRead(CamelModel):
    """`POST /complaints/{ticketId}/share` → `{token, createdAt}`."""

    token: str
    created_at: UtcDatetime


class SharedComplaintRead(CamelModel):
    """`GET /share/{token}`: exactly these fields, nothing else.

    Never the description, the AI summary (a paraphrase that could carry
    personal details), the owner, the photo URL or the coordinates.
    """

    model_config = ConfigDict(extra="forbid")

    ticket_id: str
    category: str
    department: str
    urgency: Urgency
    status: ComplaintStatus
    status_history: list[StatusHistoryEntry]
    area_name: str | None = None
    created_at: UtcDatetime
