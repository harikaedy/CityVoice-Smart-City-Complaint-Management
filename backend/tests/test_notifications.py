"""Notifications: created by the outbox NotificationHandler per event type,
idempotent per (eventId, userId), and the caller-scoped endpoints."""

import asyncio
from datetime import UTC, datetime

from app.core.clock import utcnow
from app.domain.enums import EventType
from app.outbox.handlers import build_default_registry
from app.repositories.base import without_id
from app.repositories.complaint_repository import ComplaintRepository
from app.schemas.events import OutboxEvent
from app.seed import build_seed_documents
from tests.helpers import ADMIN_EMAIL, API, file_complaint, run_relay, sign_in

SECOND_ADMIN = "second.admin@example.com"
PAST = datetime(2000, 1, 1, tzinfo=UTC)


async def _items(client) -> list[dict]:
    response = await client.get(f"{API}/notifications")
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def _unread(client) -> int:
    response = await client.get(f"{API}/notifications/unread-count")
    assert response.status_code == 200, response.text
    return response.json()["count"]


async def test_status_change_notifies_the_owner(make_client, ai, db, settings) -> None:
    ai.answer = {"category": "Roads & Potholes", "urgency": "High", "summary": "Pothole"}
    citizen, admin = make_client(), make_client()
    await sign_in(citizen, "citizen@example.com")
    await sign_in(admin, ADMIN_EMAIL)
    complaint = await file_complaint(citizen)
    ticket = complaint["ticketId"]
    patched = await admin.patch(f"{API}/complaints/{ticket}", json={"status": "In Progress"})
    assert patched.status_code == 200

    await run_relay(db, settings)

    items = await _items(citizen)
    assert len(items) == 1
    item = items[0]
    assert set(item) == {"id", "type", "ticketId", "titleKey", "params", "readAt", "createdAt"}
    assert item["type"] == "status_changed"
    assert item["titleKey"] == "notif.statusChanged"
    assert item["params"] == {"ticketId": ticket, "status": "In Progress"}
    assert item["ticketId"] == ticket
    assert item["readAt"] is None
    assert await _unread(citizen) == 1
    # A High complaint doesn't notify admins.
    assert await _items(admin) == []


async def test_new_critical_complaint_notifies_every_admin(make_client, ai, db, settings) -> None:
    settings.admin_emails = [ADMIN_EMAIL, SECOND_ADMIN]
    admins = [make_client(), make_client()]
    await sign_in(admins[0], ADMIN_EMAIL)
    await sign_in(admins[1], SECOND_ADMIN)
    citizen = make_client()
    await sign_in(citizen, "citizen@example.com")

    complaint = await file_complaint(citizen)  # the fake AI says Critical
    await run_relay(db, settings)

    for admin in admins:
        items = await _items(admin)
        assert [i["titleKey"] for i in items] == ["notif.newCritical"]
        assert items[0]["params"] == {
            "ticketId": complaint["ticketId"],
            "category": "Drainage & Sewage",
        }
    assert await _items(citizen) == []


async def test_successful_retriage_notifies_the_owner(make_client, ai, db, settings) -> None:
    ai.answer = None  # AI down at submit -> fallback + deferred re-triage
    citizen = make_client()
    await sign_in(citizen, "citizen@example.com")
    complaint = await file_complaint(citizen)
    assert complaint["triage"]["pending"] is True

    await run_relay(db, settings)  # re-triage still failing
    assert await _items(citizen) == []

    ai.answer = {"category": "Water Supply", "urgency": "High", "summary": "No water"}
    # Make the backed-off event due again.
    await db["outbox"].update_many(
        {"type": str(EventType.COMPLAINT_TRIAGE_REQUESTED)}, {"$set": {"nextAttemptAt": PAST}}
    )
    await run_relay(db, settings)

    items = await _items(citizen)
    assert [i["titleKey"] for i in items] == ["notif.retriaged"]
    assert items[0]["params"] == {"ticketId": complaint["ticketId"], "category": "Water Supply"}


async def test_notifications_are_idempotent_per_event(make_client, ai, db, settings) -> None:
    citizen, admin = make_client(), make_client()
    await sign_in(citizen, "citizen@example.com")
    await sign_in(admin, ADMIN_EMAIL)
    complaint = await file_complaint(citizen)  # Critical -> notifies the admin
    await admin.patch(f"{API}/complaints/{complaint['ticketId']}", json={"status": "Resolved"})

    registry = build_default_registry(db, settings=settings)
    events = [
        OutboxEvent.model_validate(without_id(doc))
        for doc in await db["outbox"].find({}).to_list(None)
    ]
    assert {str(e.type) for e in events} == {"complaint.created", "complaint.status_changed"}
    for event in events:
        for _ in range(3):  # at-least-once delivery: the same event, redelivered
            for handler in registry.handlers_for(event.type):
                if handler.name == "notification":
                    await handler.handle(event)

    assert await db["notifications"].count_documents({}) == 2  # owner + admin, once each
    assert await _unread(citizen) == 1
    assert await _unread(admin) == 1


async def test_seed_complaints_without_owner_notify_nobody(make_client, db, settings) -> None:
    await ComplaintRepository(db).insert_many(build_seed_documents(utcnow()))
    admin = make_client()
    await sign_in(admin, ADMIN_EMAIL)
    response = await admin.patch(f"{API}/complaints/CV-1002", json={"status": "In Progress"})
    assert response.status_code == 200
    await run_relay(db, settings)
    assert await db["notifications"].count_documents({}) == 0


async def test_read_endpoints_are_scoped_and_ordered(make_client, ai, db, settings) -> None:
    citizen, other, admin = make_client(), make_client(), make_client()
    await sign_in(citizen, "citizen@example.com")
    await sign_in(other, "other@example.com")
    await sign_in(admin, ADMIN_EMAIL)
    ai.answer = {"category": "Roads & Potholes", "urgency": "Low", "summary": "Pothole"}
    first = await file_complaint(citizen)
    second = await file_complaint(citizen, "Streetlight flickering all night near the temple.")
    for ticket, new_status in (
        (first["ticketId"], "In Progress"),
        (second["ticketId"], "In Progress"),
        (first["ticketId"], "Resolved"),
    ):
        await admin.patch(f"{API}/complaints/{ticket}", json={"status": new_status})
        await run_relay(db, settings)
        await asyncio.sleep(0.01)  # distinct millisecond timestamps

    items = await _items(citizen)
    assert len(items) == 3
    assert await _unread(citizen) == 3
    newest, middle, oldest = items

    # Another user can't read or mark someone else's notification.
    assert await _items(other) == []
    assert (await other.post(f"{API}/notifications/{oldest['id']}/read")).status_code == 404
    assert (await citizen.post(f"{API}/notifications/not-an-id/read")).status_code == 404

    # Mark the newest read: it drops below the unread ones.
    assert (await citizen.post(f"{API}/notifications/{newest['id']}/read")).status_code == 204
    assert (await citizen.post(f"{API}/notifications/{newest['id']}/read")).status_code == 204
    reordered = await _items(citizen)
    assert [i["id"] for i in reordered] == [middle["id"], oldest["id"], newest["id"]]
    assert reordered[2]["readAt"] is not None
    assert await _unread(citizen) == 2

    limited = await citizen.get(f"{API}/notifications", params={"limit": 1})
    assert [i["id"] for i in limited.json()["items"]] == [middle["id"]]

    assert (await citizen.post(f"{API}/notifications/read-all")).status_code == 204
    assert await _unread(citizen) == 0


async def test_notifications_need_sign_in(client) -> None:
    for method, path in (
        ("get", "/notifications"),
        ("get", "/notifications/unread-count"),
        ("post", "/notifications/read-all"),
        ("post", "/notifications/abc/read"),
    ):
        response = await getattr(client, method)(f"{API}{path}")
        assert response.status_code == 401
        assert response.json()["code"] == "NOT_AUTHENTICATED"
