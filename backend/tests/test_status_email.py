"""Status-change email: subjects, escaping, recipients, idempotent delivery.

Offline: the sender is `FakeEmailSender` or an `httpx.MockTransport`."""

import json
import logging
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.domain.enums import ComplaintStatus, EventType, Urgency
from app.outbox.handlers import EmailHandler, status_email_recipients
from app.repositories.email_delivery_repository import EmailDeliveryRepository
from app.schemas.events import ComplaintStatusChangedPayload, OutboxEvent
from app.services.email.base import EmailDeliveryError, EmailMessage, mask_email
from app.services.email.senders import LogEmailSender, ResendEmailSender
from app.services.email.templates import (
    citizen_message,
    clean_subject,
    team_message,
    thumbnail_url,
)
from tests.helpers import ADMIN_EMAIL, API, FakeEmailSender, file_complaint, make_jpeg, run_relay, sign_in

PUBLIC_URL = "http://app.example.test"
PHOTO_URL = "https://res.cloudinary.com/test-cloud/image/upload/v1/cityvoice/u/p.jpg"
CITIZEN = "citizen@example.com"


def _payload(**overrides: object) -> ComplaintStatusChangedPayload:
    fields: dict[str, object] = {
        "ticket_id": "CV-1042",
        "from_status": ComplaintStatus.NEW,
        "to_status": ComplaintStatus.IN_PROGRESS,
        "department": "Water Supply",
        "urgency": Urgency.CRITICAL,
        "version": 2,
        "changed_at": datetime(2026, 12, 3, 4, 30, tzinfo=UTC),
        "owner_email": CITIZEN,
        "owner_name": "Ann",
        "category": "Drainage & Sewage",
        "ai_summary": "Sewage overflow near school",
        "description": "Sewage overflowing near the school gate.",
        "location": "Jones Road, Saidapet",
        "photo_url": None,
        "actor_email": ADMIN_EMAIL,
    }
    fields.update(overrides)
    return ComplaintStatusChangedPayload.model_validate(fields)


# ---- subjects (spec 2.3) ----------------------------------------------------------


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        (ComplaintStatus.NEW, ComplaintStatus.IN_PROGRESS, "CV-1042 · Drainage & Sewage: work has started"),
        (ComplaintStatus.NEW, ComplaintStatus.RESOLVED, "CV-1042 · Drainage & Sewage: resolved"),
        (ComplaintStatus.IN_PROGRESS, ComplaintStatus.RESOLVED, "CV-1042 · Drainage & Sewage: resolved"),
        (ComplaintStatus.RESOLVED, ComplaintStatus.IN_PROGRESS, "CV-1042 · Drainage & Sewage: reopened"),
    ],
)
def test_citizen_subject_follows_the_transition_table(old, new, expected) -> None:
    subject, _, _ = citizen_message(_payload(from_status=old, to_status=new), public_url=PUBLIC_URL)
    assert subject == expected


def test_citizen_subject_for_any_other_transition_names_the_new_status() -> None:
    # The "any other" row. No allowed transition reaches it, so build the payload directly.
    payload = _payload(from_status=ComplaintStatus.IN_PROGRESS, to_status=ComplaintStatus.NEW)
    subject, _, _ = citizen_message(payload, public_url=PUBLIC_URL)
    assert subject == "CV-1042 · Drainage & Sewage: now New"


def test_team_subject_matches_the_spec_example() -> None:
    subject, _, _ = team_message(_payload(), public_url=PUBLIC_URL)
    assert subject == "[Critical] CV-1042 New → In Progress · Drainage & Sewage"


def test_subjects_are_single_line_and_cut_at_150_characters() -> None:
    hostile = _payload(category="Drainage\r\nBcc: victim@example.com " + "x" * 300)
    subject, _, _ = team_message(hostile, public_url=PUBLIC_URL)
    assert "\r" not in subject and "\n" not in subject
    assert len(subject) <= 150
    assert clean_subject("a\r\nb") == "a b"


def test_citizen_greeting_without_a_name() -> None:
    _, html_body, text = citizen_message(_payload(owner_name=None), public_url=PUBLIC_URL)
    assert "Hello," in html_body
    assert text.startswith("Hello,\n")


# ---- escaping and links (spec 2.5) ----------------------------------------------


HOSTILE_DESCRIPTION = '<script>alert("x")</script><img src=x onerror=alert(1)>'


def test_team_copy_escapes_complaint_text() -> None:
    payload = _payload(
        description=HOSTILE_DESCRIPTION,
        owner_name="<b>Ann</b>",
        ai_summary="<i>summary</i>",
        location="<u>Jones</u>",
    )
    _, html_body, text = team_message(payload, public_url=PUBLIC_URL)
    assert "<script" not in html_body
    assert "<img" not in html_body
    assert "&lt;script&gt;" in html_body
    assert "&lt;i&gt;summary&lt;/i&gt;" in html_body
    assert "&lt;u&gt;Jones&lt;/u&gt;" in html_body
    # The plain-text part is not HTML, so it carries the raw text.
    assert HOSTILE_DESCRIPTION in text


def test_citizen_email_leaves_the_description_out() -> None:
    _, html_body, text = citizen_message(
        _payload(description=HOSTILE_DESCRIPTION), public_url=PUBLIC_URL
    )
    assert "script" not in html_body
    assert "script" not in text


def test_links_are_built_from_the_public_url_only() -> None:
    _, citizen_html, _ = citizen_message(_payload(), public_url=PUBLIC_URL)
    _, team_html, _ = team_message(_payload(), public_url=PUBLIC_URL)
    assert f'href="{PUBLIC_URL}/mine/CV-1042"' in citizen_html
    assert f"{PUBLIC_URL}/admin/complaints?open=CV-1042" in team_html


def test_photo_thumbnail_uses_the_cloudinary_transform() -> None:
    payload = _payload(photo_url=PHOTO_URL)
    _, citizen_html, citizen_text = citizen_message(payload, public_url=PUBLIC_URL)
    _, team_html, _ = team_message(payload, public_url=PUBLIC_URL)
    expected = PHOTO_URL.replace("/image/upload/", "/image/upload/w_480,c_limit/")
    assert expected in citizen_html and expected in team_html and expected in citizen_text


def test_thumbnail_is_dropped_for_non_https_or_missing_photos() -> None:
    assert thumbnail_url(None) is None
    assert thumbnail_url("javascript:alert(1)") is None
    assert thumbnail_url("http://example.com/p.jpg") is None
    _, html_body, _ = citizen_message(_payload(photo_url=None), public_url=PUBLIC_URL)
    assert "<img" not in html_body


def test_citizen_html_escapes_the_greeting_name() -> None:
    _, html_body, _ = citizen_message(_payload(owner_name="<b>Ann</b>"), public_url=PUBLIC_URL)
    assert "&lt;b&gt;Ann&lt;/b&gt;" in html_body
    assert "<b>Ann</b>" not in html_body


def test_status_line_uses_ist() -> None:
    # 04:30 UTC is 10:00 IST (+05:30).
    _, html_body, _ = citizen_message(_payload(), public_url=PUBLIC_URL)
    assert "03 Dec 2026, 10:00 IST" in html_body


# ---- recipients (spec 2.1) --------------------------------------------------------


def test_recipients_are_lower_cased_and_deduplicated() -> None:
    recipients = status_email_recipients(
        "Citizen@Example.com", ["admin@x.com", "ADMIN@x.com ", " ", "boss@x.com"]
    )
    assert recipients == [
        ("citizen@example.com", True),
        ("admin@x.com", False),
        ("boss@x.com", False),
    ]


def test_citizen_is_skipped_when_owner_email_is_null() -> None:
    assert status_email_recipients(None, ["admin@x.com"]) == [("admin@x.com", False)]
    assert status_email_recipients("  ", ["admin@x.com"]) == [("admin@x.com", False)]


def test_owner_who_is_also_an_admin_gets_one_message() -> None:
    recipients = status_email_recipients("admin@x.com", ["ADMIN@x.com"])
    assert recipients == [("admin@x.com", True)]


def test_masked_addresses_keep_only_the_first_letter() -> None:
    assert mask_email("person@gmail.com") == "p***@gmail.com"


# ---- delivery idempotency and retries (spec 2.1) ----------------------------------


async def _status_event(db, event_id: str | None = None) -> OutboxEvent:
    docs = await db["outbox"].find({"type": str(EventType.COMPLAINT_STATUS_CHANGED)}).to_list(None)
    assert docs, "no status_changed event in the outbox"
    doc = docs[-1]
    doc.pop("_id", None)
    return OutboxEvent.model_validate(doc)


async def _file_and_move(make_client, db, settings) -> str:
    citizen, admin = make_client(), make_client()
    await sign_in(citizen, CITIZEN)
    await sign_in(admin, ADMIN_EMAIL)
    complaint = await file_complaint(citizen)
    ticket = complaint["ticketId"]
    response = await admin.patch(f"{API}/complaints/{ticket}", json={"status": "In Progress"})
    assert response.status_code == 200, response.text
    return ticket


async def test_status_change_emails_citizen_and_team_copy(make_client, db, settings, ai) -> None:
    ticket = await _file_and_move(make_client, db, settings)
    sender = FakeEmailSender()

    await run_relay(db, settings, email_sender=sender)

    by_recipient = {message.to: message for message in sender.sent}
    assert set(by_recipient) == {CITIZEN, ADMIN_EMAIL}
    assert by_recipient[CITIZEN].subject == f"{ticket} · Drainage & Sewage: work has started"
    assert by_recipient[ADMIN_EMAIL].subject == (
        f"[Critical] {ticket} New → In Progress · Drainage & Sewage"
    )
    assert "Sewage" in by_recipient[ADMIN_EMAIL].text


async def test_replaying_the_same_event_sends_nothing_twice(make_client, db, settings, ai) -> None:
    await _file_and_move(make_client, db, settings)
    sender = FakeEmailSender()
    await run_relay(db, settings, email_sender=sender)
    first = len(sender.sent)
    assert first == 2

    # At-least-once delivery: the same event is handed to the relay again.
    await db["outbox"].update_many(
        {"type": str(EventType.COMPLAINT_STATUS_CHANGED)},
        {"$set": {"status": "pending", "nextAttemptAt": datetime.now(UTC) - timedelta(seconds=1)}},
    )
    await run_relay(db, settings, email_sender=sender)

    assert len(sender.sent) == first
    assert await db["email_deliveries"].count_documents({}) == 2


async def test_failed_send_raises_and_the_retry_sends_only_the_missing_recipient(
    make_client, db, settings, ai
) -> None:
    await _file_and_move(make_client, db, settings)
    event = await _status_event(db)
    sender = FakeEmailSender()
    sender.fail_for = {ADMIN_EMAIL}
    handler = EmailHandler(
        settings=settings, sender=sender, deliveries=EmailDeliveryRepository(db)
    )

    with pytest.raises(EmailDeliveryError):
        await handler.handle(event)
    assert [m.to for m in sender.sent] == [CITIZEN]  # the citizen was recorded first

    sender.fail_for = set()
    await handler.handle(event)  # the relay's retry
    assert [m.to for m in sender.sent] == [CITIZEN, ADMIN_EMAIL]
    assert await db["email_deliveries"].count_documents({}) == 2


async def test_status_event_carries_the_email_fields(make_client, db, settings, ai, image_store) -> None:
    citizen, admin = make_client(), make_client()
    await sign_in(citizen, CITIZEN)
    await sign_in(admin, ADMIN_EMAIL)
    upload = (
        await citizen.post(
            f"{API}/media/complaint-photo", files={"file": ("p.jpg", make_jpeg(), "image/jpeg")}
        )
    ).json()
    long_text = "Sewage overflowing near the school gate. " * 20  # > 280 characters
    created = await citizen.post(
        f"{API}/complaints",
        json={
            "description": long_text,
            "location": "Jones Road, Saidapet",
            "photoPublicId": upload["publicId"],
        },
    )
    ticket = created.json()["ticketId"]
    await admin.patch(f"{API}/complaints/{ticket}", json={"status": "Resolved"})

    event = await _status_event(db)
    payload = event.parsed_payload()
    assert isinstance(payload, ComplaintStatusChangedPayload)
    assert payload.owner_email == CITIZEN
    assert payload.actor_email == ADMIN_EMAIL
    assert payload.category == created.json()["category"]
    assert payload.photo_url == upload["url"]
    assert payload.description is not None and len(payload.description) == 280
    assert payload.owner_name is not None  # the citizen's display name


# ---- senders ----------------------------------------------------------------------


async def test_log_sender_never_logs_the_body(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)
    message = EmailMessage(
        to="person@gmail.com",
        subject="CV-1 · Drainage & Sewage: resolved",
        html="<p>SECRET-BODY-MARKER</p>",
        text="SECRET-BODY-MARKER",
    )
    await LogEmailSender().send(message)
    logged = caplog.text
    assert "p***@gmail.com" in logged
    assert "person@gmail.com" not in logged
    assert "SECRET-BODY-MARKER" not in logged


async def test_resend_sender_posts_with_bearer_auth_and_raises_on_failure() -> None:
    seen: list[httpx.Request] = []
    status = {"code": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status["code"], json={"id": "x"})

    sender = ResendEmailSender(
        api_key="re_test_key",
        sender="CityVoice <onboarding@resend.dev>",
        timeout_seconds=5,
        transport=httpx.MockTransport(handler),
    )
    message = EmailMessage(
        to="person@gmail.com", subject="s", html="<p>h</p>", text="t", idempotency_key="ev:person@gmail.com"
    )
    await sender.send(message)

    request = seen[0]
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["Authorization"] == "Bearer re_test_key"
    assert request.headers["Idempotency-Key"] == "ev:person@gmail.com"
    assert json.loads(request.content)["to"] == ["person@gmail.com"]

    status["code"] = 500
    with pytest.raises(EmailDeliveryError) as caught:
        await sender.send(message)
    assert "HTTP 500" in str(caught.value)
    assert "person@gmail.com" not in str(caught.value)


# ---- settings guards --------------------------------------------------------------


def test_resend_without_a_key_refuses_to_start() -> None:
    with pytest.raises(ValidationError, match="RESEND_API_KEY"):
        Settings(_env_file=None, email_provider="resend")
    settings = Settings(_env_file=None, email_provider="resend", resend_api_key="re_123")
    assert settings.resend_api_key is not None
    assert "re_123" not in repr(settings)  # the key stays out of reprs


def test_app_public_url_must_be_http_or_https() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_public_url="javascript:alert(1)")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_public_url="ftp://example.com")
    assert Settings(_env_file=None, app_public_url="https://cityvoice.example/").app_public_url == (
        "https://cityvoice.example"
    )


def test_cloudinary_secret_stays_out_of_reprs() -> None:
    settings = Settings(_env_file=None, cloudinary_api_secret="super-secret-value")
    assert "super-secret-value" not in repr(settings)
    assert "super-secret-value" not in str(settings.model_dump())
