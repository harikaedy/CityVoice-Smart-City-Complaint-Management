"""Status-change email content. Pure functions: payload in, `(subject, html, text)` out.

Complaint text is untrusted input, so every dynamic value in the HTML goes
through `html.escape`. Links are built only from `app_public_url`. Subjects are
single lines (control characters become spaces) and are cut at 150 characters.
"""

import html
import re
from datetime import UTC, datetime, timedelta, timezone

from app.domain.enums import ComplaintStatus
from app.schemas.events import ComplaintStatusChangedPayload

SUBJECT_MAX_CHARS = 150
THUMBNAIL_TRANSFORMATION = "w_480,c_limit"
_CLOUDINARY_UPLOAD_MARKER = "/image/upload/"
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]+")
# Fixed offset: India has no daylight saving time.
IST = timezone(timedelta(hours=5, minutes=30), name="IST")
FOOTER_CITIZEN = "You're receiving this because you reported this issue on CityVoice."
_NOT_RECORDED = "-"

Rendered = tuple[str, str, str]


def clean_subject(subject: str) -> str:
    """One line, at most 150 characters: no CR, LF or other control characters."""
    single_line = " ".join(_CONTROL_CHARS.sub(" ", subject).split())
    return single_line[:SUBJECT_MAX_CHARS]


def thumbnail_url(photo_url: str | None) -> str | None:
    """The Cloudinary thumbnail for a photo: `w_480,c_limit` inserted after
    `/image/upload/`. Anything other than an https URL is dropped."""
    if photo_url is None or not photo_url.startswith("https://"):
        return None
    if _CLOUDINARY_UPLOAD_MARKER not in photo_url:
        return photo_url
    return photo_url.replace(
        _CLOUDINARY_UPLOAD_MARKER,
        f"{_CLOUDINARY_UPLOAD_MARKER}{THUMBNAIL_TRANSFORMATION}/",
        1,
    )


def citizen_subject(payload: ComplaintStatusChangedPayload) -> tuple[str, str]:
    """`(subject, headline)` for the citizen, by transition (spec section 2.3)."""
    ticket = payload.ticket_id
    category = _category(payload)
    old, new = payload.from_status, payload.to_status
    if old == ComplaintStatus.NEW and new == ComplaintStatus.IN_PROGRESS:
        return f"{ticket} · {category}: work has started", "Work has started on your complaint"
    if new == ComplaintStatus.RESOLVED:
        return f"{ticket} · {category}: resolved", "Your complaint has been resolved"
    if old == ComplaintStatus.RESOLVED and new == ComplaintStatus.IN_PROGRESS:
        return f"{ticket} · {category}: reopened", "Your complaint has been reopened"
    return f"{ticket} · {category}: now {new}", "Your complaint has been updated"


def team_subject(payload: ComplaintStatusChangedPayload) -> str:
    """`[Critical] CV-1042 New → In Progress · Drainage & Sewage`."""
    return (
        f"[{payload.urgency}] {payload.ticket_id} {payload.from_status} → "
        f"{payload.to_status} · {_category(payload)}"
    )


def citizen_message(payload: ComplaintStatusChangedPayload, *, public_url: str) -> Rendered:
    raw_subject, headline = citizen_subject(payload)
    subject = clean_subject(raw_subject)
    link = f"{public_url}/mine/{payload.ticket_id}"
    thumb = thumbnail_url(payload.photo_url)
    status_line = _status_line(payload)
    greeting = f"Hello {payload.owner_name}," if payload.owner_name else "Hello,"

    photo_html = ""
    if thumb is not None:
        photo_html = (
            f'<p><img src="{_e(thumb)}" width="480" alt="Photo attached to your complaint" '
            'style="max-width:100%;height:auto;border-radius:6px;"></p>'
        )
    body_html = (
        f"<p>{_e(greeting)}</p>"
        f"<h2 style=\"font-size:18px;margin:0 0 12px\">{_e(headline)}</h2>"
        "<table role=\"presentation\" cellpadding=\"4\" style=\"font-size:14px\">"
        f"<tr><td>Ticket</td><td><strong>{_e(payload.ticket_id)}</strong></td></tr>"
        f"<tr><td>Category</td><td>{_e(_category(payload))}</td></tr>"
        f"<tr><td>Department</td><td>{_e(_or_dash(payload.department))}</td></tr>"
        f"<tr><td>Location</td><td>{_e(_or_dash(payload.location))}</td></tr>"
        f"<tr><td>Status</td><td>{_e(status_line)}</td></tr>"
        "</table>"
        f"{photo_html}"
        f'<p><a href="{_e(link)}" style="display:inline-block;padding:10px 16px;'
        'background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:6px">'
        "View your complaint</a></p>"
        f'<p style="color:#6b7280;font-size:12px">{_e(FOOTER_CITIZEN)}</p>'
    )
    html_doc = _document(body_html)

    text_lines = [
        greeting,
        "",
        headline,
        "",
        f"Ticket: {payload.ticket_id}",
        f"Category: {_category(payload)}",
        f"Department: {_or_dash(payload.department)}",
        f"Location: {_or_dash(payload.location)}",
        f"Status: {status_line}",
    ]
    if thumb is not None:
        text_lines.append(f"Photo: {thumb}")
    text_lines += ["", f"View your complaint: {link}", "", FOOTER_CITIZEN]
    return subject, html_doc, "\n".join(text_lines)


def team_message(payload: ComplaintStatusChangedPayload, *, public_url: str) -> Rendered:
    subject = clean_subject(team_subject(payload))
    link = f"{public_url}/admin/complaints?open={payload.ticket_id}"
    thumb = thumbnail_url(payload.photo_url)
    when = _ist_time(payload.changed_at)
    status_change = f"{payload.from_status} → {payload.to_status}"
    actor = _or_dash(payload.actor_email)

    rows = [
        ("Ticket", payload.ticket_id),
        ("Urgency", str(payload.urgency)),
        ("Category", _category(payload)),
        ("Department", _or_dash(payload.department)),
        ("Status change", status_change),
        ("Changed by", actor),
        ("Time", when),
    ]
    table = "".join(
        f'<tr><td style="color:#6b7280">{_e(label)}</td><td>{_e(value)}</td></tr>'
        for label, value in rows
    )
    description = _or_dash(payload.description)
    photo_html = ""
    if thumb is not None:
        photo_html = (
            f'<p><img src="{_e(thumb)}" width="480" alt="Photo attached to the complaint" '
            'style="max-width:100%;height:auto;border-radius:6px;"></p>'
        )
    body_html = (
        f"<h2 style=\"font-size:18px;margin:0 0 12px\">{_e(subject)}</h2>"
        f"<table role=\"presentation\" cellpadding=\"4\" style=\"font-size:14px\">{table}</table>"
        "<p><strong>Description</strong></p>"
        f"<blockquote style=\"margin:0 0 12px;padding-left:12px;border-left:3px solid #e5e7eb\">"
        f"{_e(description)}</blockquote>"
        f"<p><strong>AI summary</strong><br>{_e(_or_dash(payload.ai_summary))}</p>"
        f"<p><strong>Location</strong><br>{_e(_or_dash(payload.location))}</p>"
        f"{photo_html}"
        f'<p><a href="{_e(link)}" style="display:inline-block;padding:10px 16px;'
        'background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:6px">'
        "Open in the admin console</a></p>"
    )
    html_doc = _document(body_html)

    text_lines = [
        subject,
        "",
        f"Ticket: {payload.ticket_id}",
        f"Urgency: {payload.urgency}",
        f"Category: {_category(payload)}",
        f"Department: {_or_dash(payload.department)}",
        f"Status change: {status_change}",
        f"Changed by: {actor}",
        f"Time: {when}",
        "",
        "Description:",
        description,
        "",
        f"AI summary: {_or_dash(payload.ai_summary)}",
        f"Location: {_or_dash(payload.location)}",
    ]
    if thumb is not None:
        text_lines.append(f"Photo: {thumb}")
    text_lines += ["", f"Open in the admin console: {link}"]
    return subject, html_doc, "\n".join(text_lines)


# ---- helpers ----------------------------------------------------------------


def _e(value: object) -> str:
    return html.escape(str(value), quote=True)


def _or_dash(value: str | None) -> str:
    return value if value else _NOT_RECORDED


def _category(payload: ComplaintStatusChangedPayload) -> str:
    return payload.category or "Complaint"


def _ist_time(moment: datetime) -> str:
    aware = moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)
    return f"{aware.astimezone(IST):%d %b %Y, %H:%M} IST"


def _status_line(payload: ComplaintStatusChangedPayload) -> str:
    return f"{payload.from_status} → {payload.to_status} ({_ist_time(payload.changed_at)})"


def _document(body: str) -> str:
    return (
        "<!doctype html><html><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>"
        "<body style=\"margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;"
        f"color:#1f2933;line-height:1.5;background:#ffffff\">{body}</body></html>"
    )
