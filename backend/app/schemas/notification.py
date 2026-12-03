"""In-app notifications (the bell). `titleKey` + `params` let the frontend
translate the text; the backend never stores rendered sentences."""

from pydantic import Field

from app.domain.enums import NotificationType
from app.schemas.common import CamelModel, UtcDatetime

DEFAULT_NOTIFICATION_LIMIT = 20
MAX_NOTIFICATION_LIMIT = 50

TITLE_STATUS_CHANGED = "notif.statusChanged"
TITLE_RETRIAGED = "notif.retriaged"
TITLE_NEW_CRITICAL = "notif.newCritical"


class NotificationDocument(CamelModel):
    """A document in `notifications`: unique `(eventId, userId)`, TTL on `createdAt`."""

    user_id: str
    type: NotificationType
    ticket_id: str | None = None
    title_key: str
    params: dict[str, str] = Field(default_factory=dict)
    read_at: UtcDatetime | None = None
    created_at: UtcDatetime
    # The outbox event that produced it: a redelivery can't notify twice.
    event_id: str


class NotificationRead(CamelModel):
    """`{id, type, ticketId, titleKey, params, readAt, createdAt}`."""

    id: str
    type: NotificationType
    ticket_id: str | None = None
    title_key: str
    params: dict[str, str]
    read_at: UtcDatetime | None = None
    created_at: UtcDatetime


class NotificationList(CamelModel):
    items: list[NotificationRead]


class UnreadCountRead(CamelModel):
    count: int = Field(ge=0)
