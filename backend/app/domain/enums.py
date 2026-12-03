"""Domain enumerations. Values are the exact strings stored and returned."""

from enum import StrEnum
from typing import Literal

# Where a complaint's category/urgency came from: the model, or the safe
# General/Low fallback used when the model was unavailable.
TriageSource = Literal["ai", "fallback"]


class ComplaintStatus(StrEnum):
    NEW = "New"
    IN_PROGRESS = "In Progress"
    RESOLVED = "Resolved"


class Urgency(StrEnum):
    CRITICAL = "Critical"
    HIGH = "High"
    LOW = "Low"


class EventType(StrEnum):
    COMPLAINT_CREATED = "complaint.created"
    COMPLAINT_STATUS_CHANGED = "complaint.status_changed"
    # Emitted when create fell back; the relay retries AI triage until it works.
    COMPLAINT_TRIAGE_REQUESTED = "complaint.triage_requested"


class Role(StrEnum):
    CITIZEN = "citizen"
    ADMIN = "admin"


class OutboxStatus(StrEnum):
    PENDING = "pending"
    PROCESSING = "processing"
    PROCESSED = "processed"
    DEAD = "dead"


COMPLAINT_AGGREGATE = "complaint"
