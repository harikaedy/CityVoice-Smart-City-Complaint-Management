"""Outbox event handlers.

Delivery is at-least-once: if one handler fails, the whole event is retried
and handlers that already succeeded run again. Every handler must therefore
be idempotent (keyed on `eventId`) and tolerant of out-of-order delivery.
"""

import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable, Iterable
from typing import Protocol

from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.clock import Clock, utcnow
from app.core.config import Settings, get_settings
from app.domain.enums import EventType, NotificationType, Role, Urgency
from app.repositories.audit_log_repository import AuditLogRepository
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.email_delivery_repository import EmailDeliveryRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.user_repository import UserRepository
from app.schemas.events import (
    ComplaintCreatedPayload,
    ComplaintStatusChangedPayload,
    ComplaintTriageRequestedPayload,
    OutboxEvent,
)
from app.schemas.notification import (
    TITLE_NEW_CRITICAL,
    TITLE_RETRIAGED,
    TITLE_STATUS_CHANGED,
    NotificationDocument,
)
from app.services.email.base import EmailMessage, EmailSender
from app.services.email.senders import build_email_sender
from app.services.email.templates import citizen_message, team_message
from app.services.triage_service import Triage, triage

TriageFn = Callable[[str], Awaitable[Triage]]

logger = logging.getLogger(__name__)


class EventHandler(Protocol):
    name: str

    async def handle(self, event: OutboxEvent) -> None: ...


class HandlerRegistry:
    """Maps each event type to the handlers subscribed to it."""

    def __init__(self) -> None:
        self._handlers: dict[EventType, list[EventHandler]] = defaultdict(list)

    def register(self, event_type: EventType, handler: EventHandler) -> None:
        self._handlers[event_type].append(handler)

    def handlers_for(self, event_type: EventType) -> list[EventHandler]:
        return list(self._handlers.get(event_type, []))


class AuditLogHandler:
    """Appends every domain event to `audit_log` exactly once (unique eventId)."""

    name = "audit_log"

    def __init__(self, repository: AuditLogRepository, clock: Clock = utcnow) -> None:
        self._repository = repository
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        inserted = await self._repository.record_once(
            event_id=event.event_id,
            event_type=str(event.type),
            aggregate_type=event.aggregate_type,
            aggregate_id=event.aggregate_id,
            payload=event.payload,
            occurred_at=event.created_at,
            recorded_at=self._clock(),
        )
        if not inserted:
            logger.debug("audit entry already recorded event_id=%s", event.event_id)


class NotificationHandler:
    """Creates in-app notifications (the bell) from domain events.

    * `complaint.status_changed` -> the owner: `notif.statusChanged {ticketId, status}`.
    * `complaint.triage_requested`, once the re-triage has succeeded -> the
      owner: `notif.retriaged {ticketId, category}`. Registered after
      `RetriageHandler`, so it runs only when that handler didn't raise, and
      it reads the complaint to see whether the AI result landed.
    * `complaint.created` with urgency Critical -> every admin:
      `notif.newCritical {ticketId, category}`.

    Idempotent: each notification is upserted on the unique `(eventId, userId)`
    index, so a redelivered event never notifies twice. Complaints without an
    owner (seed data) notify nobody. Logs carry ids only.
    """

    name = "notification"

    def __init__(
        self,
        *,
        complaints: ComplaintRepository,
        users: UserRepository,
        notifications: NotificationRepository,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._users = users
        self._notifications = notifications
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if isinstance(payload, ComplaintCreatedPayload):
            if payload.urgency != Urgency.CRITICAL:
                return
            admins = await self._users.list_ids_by_role(Role.ADMIN)
            await self._notify(
                event,
                admins,
                NotificationType.NEW_CRITICAL,
                TITLE_NEW_CRITICAL,
                payload.ticket_id,
                {"ticketId": payload.ticket_id, "category": payload.category},
            )
        elif isinstance(payload, ComplaintStatusChangedPayload):
            complaint = await self._complaints.get_by_ticket_id(payload.ticket_id)
            if complaint is None or complaint.owner_id is None:
                return
            await self._notify(
                event,
                [complaint.owner_id],
                NotificationType.STATUS_CHANGED,
                TITLE_STATUS_CHANGED,
                payload.ticket_id,
                {"ticketId": payload.ticket_id, "status": str(payload.to_status)},
            )
        elif isinstance(payload, ComplaintTriageRequestedPayload):
            complaint = await self._complaints.get_by_ticket_id(payload.ticket_id)
            if (
                complaint is None
                or complaint.owner_id is None
                or complaint.triage.pending
                or complaint.triage.source != "ai"
            ):
                return  # still pending, or gave up and kept the fallback
            await self._notify(
                event,
                [complaint.owner_id],
                NotificationType.RETRIAGED,
                TITLE_RETRIAGED,
                payload.ticket_id,
                {"ticketId": payload.ticket_id, "category": complaint.category},
            )

    async def _notify(
        self,
        event: OutboxEvent,
        user_ids: list[str],
        notification_type: NotificationType,
        title_key: str,
        ticket_id: str,
        params: dict[str, str],
    ) -> None:
        now = self._clock()
        created = 0
        for user_id in user_ids:
            if await self._notifications.create_once(
                NotificationDocument(
                    user_id=user_id,
                    type=notification_type,
                    ticket_id=ticket_id,
                    title_key=title_key,
                    params=params,
                    created_at=now,
                    event_id=event.event_id,
                )
            ):
                created += 1
        logger.info(
            "notifications created event_id=%s type=%s ticket_id=%s recipients=%d new=%d",
            event.event_id,
            notification_type,
            ticket_id,
            len(user_ids),
            created,
        )


class TriageStillUnavailableError(Exception):
    """AI triage fell back again; raised so the relay backs off and retries."""


class RetriageHandler:
    """Retries AI triage for a complaint saved with the fallback (F1).

    Idempotent: a complaint that is missing or no longer `triage.pending` is
    skipped, and every write is a compare-and-set on `triage.pending: true`.
    Only category, department, urgency, aiSummary and `triage` change; status,
    statusHistory and version are never touched. On the event's final attempt
    the fallback is kept and `pending` cleared, so a complaint never stays
    "pending" after its event would be dead-lettered.
    """

    name = "retriage"

    def __init__(
        self,
        complaints: ComplaintRepository,
        *,
        triage_fn: TriageFn = triage,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._triage = triage_fn
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if not isinstance(payload, ComplaintTriageRequestedPayload):  # pragma: no cover
            return
        ticket_id = payload.ticket_id
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None or not complaint.triage.pending:
            logger.debug("re-triage skipped (missing or settled) ticket_id=%s", ticket_id)
            return

        result = await self._triage(complaint.description)
        now = self._clock()

        if result.source == "ai":
            applied = await self._complaints.apply_ai_triage(
                ticket_id,
                category=result.category,
                department=result.department,
                urgency=result.urgency,
                ai_summary=result.summary,
                at=now,
                provider=result.provider,
            )
            if applied:
                logger.info(
                    "re-triage succeeded ticket_id=%s category=%s urgency=%s provider=%s attempt=%d",
                    ticket_id,
                    result.category,
                    result.urgency,
                    result.provider,
                    event.attempts,
                )
            return

        if event.is_final_attempt:
            await self._complaints.record_triage_attempt(ticket_id, at=now, give_up=True)
            logger.warning(
                "re-triage gave up ticket_id=%s attempts=%d; keeping fallback triage",
                ticket_id,
                event.attempts,
            )
            return

        if not await self._complaints.record_triage_attempt(ticket_id, at=now, give_up=False):
            return  # settled concurrently (e.g. by a redelivery); nothing left to retry
        raise TriageStillUnavailableError(
            f"AI triage still unavailable for {ticket_id} "
            f"(attempt {event.attempts}/{event.max_attempts})"
        )


class EmailHandler:
    """Emails the citizen and every admin when a complaint's status changes.

    * Citizen: `ownerEmail`, when the complaint has one (seed data has none).
      Gets the citizen template.
    * Team copy: every address in `ADMIN_EMAILS`, the admin who made the change
      included. Gets the team template.
    * Recipients are lower-cased and de-duplicated. An address that is both the
      owner and an admin gets only the citizen message.

    Idempotent: each recipient has an `email_deliveries` record keyed
    `"<eventId>:<recipient>"`, written after the send. A redelivered event
    skips recipients already recorded. A send failure raises, so the relay
    retries with backoff. Logs carry the ticket id and counts only.
    """

    name = "email"

    def __init__(
        self,
        *,
        settings: Settings,
        sender: EmailSender,
        deliveries: EmailDeliveryRepository,
        clock: Clock = utcnow,
    ) -> None:
        self._settings = settings
        self._sender = sender
        self._deliveries = deliveries
        self._clock = clock

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if not isinstance(payload, ComplaintStatusChangedPayload):  # pragma: no cover
            return
        public_url = self._settings.app_public_url
        sent = 0
        already_sent = 0
        for address, is_citizen in status_email_recipients(
            payload.owner_email, self._settings.admin_emails
        ):
            key = f"{event.event_id}:{address}"
            if await self._deliveries.was_sent(key):
                already_sent += 1
                continue
            render = citizen_message if is_citizen else team_message
            subject, html_body, text = render(payload, public_url=public_url)
            await self._sender.send(
                EmailMessage(
                    to=address,
                    subject=subject,
                    html=html_body,
                    text=text,
                    idempotency_key=key,
                )
            )
            await self._deliveries.mark_sent(key, self._clock())
            sent += 1
        logger.info(
            "status email handled event_id=%s ticket_id=%s sent=%d already_sent=%d",
            event.event_id,
            payload.ticket_id,
            sent,
            already_sent,
        )


def status_email_recipients(
    owner_email: str | None, admin_emails: Iterable[str]
) -> list[tuple[str, bool]]:
    """`(address, is_citizen)` pairs: the citizen first (when there is one),
    then each admin. Lower-cased; an address appears once."""
    recipients: list[tuple[str, bool]] = []
    seen: set[str] = set()
    if owner_email and owner_email.strip():
        citizen = owner_email.strip().lower()
        seen.add(citizen)
        recipients.append((citizen, True))
    for admin in admin_emails:
        address = admin.strip().lower()
        if address and address not in seen:
            seen.add(address)
            recipients.append((address, False))
    return recipients


RegistryFactory = Callable[[AsyncIOMotorDatabase], HandlerRegistry]


def build_default_registry(
    db: AsyncIOMotorDatabase,
    *,
    triage_fn: TriageFn = triage,
    settings: Settings | None = None,
    email_sender: EmailSender | None = None,
) -> HandlerRegistry:
    """The production wiring. `settings` and `email_sender` default to the
    process settings and the configured sender; tests pass their own."""
    settings = settings or get_settings()
    registry = HandlerRegistry()
    complaints = ComplaintRepository(db)
    audit = AuditLogHandler(AuditLogRepository(db))
    notify = NotificationHandler(
        complaints=complaints,
        users=UserRepository(db),
        notifications=NotificationRepository(db),
    )
    retriage = RetriageHandler(complaints, triage_fn=triage_fn)
    email = EmailHandler(
        settings=settings,
        sender=email_sender or build_email_sender(settings),
        deliveries=EmailDeliveryRepository(db),
    )
    for event_type in EventType:
        registry.register(event_type, audit)
    registry.register(EventType.COMPLAINT_CREATED, notify)
    registry.register(EventType.COMPLAINT_STATUS_CHANGED, notify)
    registry.register(EventType.COMPLAINT_STATUS_CHANGED, email)
    registry.register(EventType.COMPLAINT_TRIAGE_REQUESTED, retriage)
    # After the re-triage: notifies the owner once the AI result has landed.
    registry.register(EventType.COMPLAINT_TRIAGE_REQUESTED, notify)
    return registry
