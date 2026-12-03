"""Complaint lifecycle rules. Mirrored by `frontend/src/api/constants.js`."""

from app.domain.enums import ComplaintStatus

STATUS_TRANSITIONS: dict[ComplaintStatus, frozenset[ComplaintStatus]] = {
    ComplaintStatus.NEW: frozenset({ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED}),
    ComplaintStatus.IN_PROGRESS: frozenset({ComplaintStatus.RESOLVED}),
    # Resolved -> In Progress is a "reopen".
    ComplaintStatus.RESOLVED: frozenset({ComplaintStatus.IN_PROGRESS}),
}


def can_transition(from_status: ComplaintStatus, to_status: ComplaintStatus) -> bool:
    return to_status in STATUS_TRANSITIONS.get(from_status, frozenset())
