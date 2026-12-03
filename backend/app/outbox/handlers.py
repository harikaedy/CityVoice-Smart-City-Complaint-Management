"""Outbox event handlers.

Delivery is at-least-once: if one handler fails, the whole event is retried
and handlers that already succeeded run again. Every handler must therefore
be idempotent (keyed on `eventId`) and tolerant of out-of-order delivery.
"""

import logging
from collections import defaultdict
from collections.abc import Callable
from typing import Protocol

from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.clock import Clock, utcnow
from app.domain.enums import EventType
from app.repositories.audit_log_repository import AuditLogRepository
from app.schemas.events import (
    ComplaintCreatedPayload,
    ComplaintStatusChangedPayload,
    OutboxEvent,
)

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
    """Stub for citizen/department notifications (SMS / WhatsApp / email).

    Today it emits a structured log line; a real channel adapter replaces the
    body without touching the relay. Real providers should pass `eventId` as
    their idempotency key.
    """

    name = "notification"

    async def handle(self, event: OutboxEvent) -> None:
        payload = event.parsed_payload()
        if isinstance(payload, ComplaintCreatedPayload):
            message = (
                f"Complaint {payload.ticket_id} registered and routed to "
                f"{payload.department} ({payload.urgency})."
            )
            audience = payload.department
        elif isinstance(payload, ComplaintStatusChangedPayload):
            message = (
                f"Complaint {payload.ticket_id} moved from {payload.from_status} "
                f"to {payload.to_status}."
            )
            audience = "citizen"
        else:  # pragma: no cover - registry only routes known types here
            return
        logger.info(
            "notification queued event_id=%s type=%s ticket_id=%s audience=%s "
            "channel=log message=%r",
            event.event_id,
            event.type,
            event.aggregate_id,
            audience,
            message,
        )


RegistryFactory = Callable[[AsyncIOMotorDatabase], HandlerRegistry]


def build_default_registry(db: AsyncIOMotorDatabase) -> HandlerRegistry:
    registry = HandlerRegistry()
    audit = AuditLogHandler(AuditLogRepository(db))
    notify = NotificationHandler()
    for event_type in EventType:
        registry.register(event_type, audit)
        registry.register(event_type, notify)
    return registry
