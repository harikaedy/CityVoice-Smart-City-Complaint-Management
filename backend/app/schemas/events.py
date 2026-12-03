"""Outbox event document and the typed payloads it carries."""

from datetime import datetime
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, Field

from app.domain.enums import (
    COMPLAINT_AGGREGATE,
    ComplaintStatus,
    EventType,
    OutboxStatus,
    Urgency,
)
from app.schemas.common import CamelModel, UtcDatetime


class ComplaintCreatedPayload(CamelModel):
    ticket_id: str
    category: str
    department: str
    urgency: Urgency
    status: ComplaintStatus
    location: str
    created_at: UtcDatetime
    # For a future "complaint received" email. Kept out of every log line.
    owner_email: str | None = None


class ComplaintStatusChangedPayload(CamelModel):
    ticket_id: str
    from_status: ComplaintStatus
    to_status: ComplaintStatus
    department: str
    urgency: Urgency
    version: int
    changed_at: UtcDatetime
    # Status email fields (added later, so every one is optional: events queued
    # before the change lack them). `description` is cut to 280 characters.
    owner_email: str | None = None
    owner_name: str | None = None
    category: str | None = None
    ai_summary: str | None = None
    description: str | None = None
    location: str | None = None
    photo_url: str | None = None
    actor_email: str | None = None


class ComplaintTriageRequestedPayload(CamelModel):
    """Ask the relay to retry AI triage. Only the ticket ID: the handler reads
    the description from the complaint, so no complaint text sits in the outbox."""

    ticket_id: str


PAYLOAD_SCHEMAS: dict[EventType, type[CamelModel]] = {
    EventType.COMPLAINT_CREATED: ComplaintCreatedPayload,
    EventType.COMPLAINT_STATUS_CHANGED: ComplaintStatusChangedPayload,
    EventType.COMPLAINT_TRIAGE_REQUESTED: ComplaintTriageRequestedPayload,
}


class OutboxEvent(CamelModel):
    """A document in the `outbox` collection."""

    event_id: str = Field(default_factory=lambda: str(uuid4()))
    type: EventType
    aggregate_type: str = COMPLAINT_AGGREGATE
    aggregate_id: str
    payload: dict[str, Any]
    status: OutboxStatus = OutboxStatus.PENDING
    attempts: int = Field(default=0, ge=0)
    max_attempts: int = Field(ge=1)
    next_attempt_at: UtcDatetime
    locked_until: UtcDatetime | None = None
    locked_by: str | None = None
    last_error: str | None = None
    created_at: UtcDatetime
    processed_at: UtcDatetime | None = None

    @classmethod
    def new(
        cls,
        event_type: EventType,
        aggregate_id: str,
        payload: BaseModel,
        *,
        max_attempts: int,
        now: datetime,
    ) -> "OutboxEvent":
        return cls(
            type=event_type,
            aggregate_id=aggregate_id,
            payload=payload.model_dump(by_alias=True),
            max_attempts=max_attempts,
            next_attempt_at=now,
            created_at=now,
        )

    @property
    def is_final_attempt(self) -> bool:
        """True on the delivery after which a failure dead-letters the event
        (`attempts` is incremented when the relay claims it)."""
        return self.attempts >= self.max_attempts

    def parsed_payload(self) -> CamelModel:
        """Validate the stored payload against its event type's schema."""
        return PAYLOAD_SCHEMAS[self.type].model_validate(self.payload)
