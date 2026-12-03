"""Domain enumerations. Values are the exact strings stored and returned."""

from enum import StrEnum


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


class Role(StrEnum):
    CITIZEN = "citizen"
    ADMIN = "admin"


class OutboxStatus(StrEnum):
    PENDING = "pending"
    PROCESSING = "processing"
    PROCESSED = "processed"
    DEAD = "dead"


COMPLAINT_AGGREGATE = "complaint"
