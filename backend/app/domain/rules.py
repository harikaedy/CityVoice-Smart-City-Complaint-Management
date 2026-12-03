"""Domain rules: the complaint lifecycle (mirrored by
`frontend/src/api/constants.js`) and role assignment."""

from collections.abc import Iterable

from app.domain.enums import ComplaintStatus, Role

STATUS_TRANSITIONS: dict[ComplaintStatus, frozenset[ComplaintStatus]] = {
    ComplaintStatus.NEW: frozenset({ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED}),
    ComplaintStatus.IN_PROGRESS: frozenset({ComplaintStatus.RESOLVED}),
    # Resolved -> In Progress is a "reopen".
    ComplaintStatus.RESOLVED: frozenset({ComplaintStatus.IN_PROGRESS}),
}


def can_transition(from_status: ComplaintStatus, to_status: ComplaintStatus) -> bool:
    return to_status in STATUS_TRANSITIONS.get(from_status, frozenset())


def role_for_email(email: str, admin_emails: Iterable[str]) -> Role:
    """Recomputed at every login: admin iff the email is allow-listed."""
    normalized = email.strip().lower()
    return Role.ADMIN if normalized in {e.strip().lower() for e in admin_emails} else Role.CITIZEN
