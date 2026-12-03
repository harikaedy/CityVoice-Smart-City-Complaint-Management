"""Complaint use cases. Each state change commits together with its outbox
event in one unit of work; nothing here talks to Motor directly."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import ConcurrencyConflictError, InvalidTransitionError, NotFoundError
from app.domain.enums import ComplaintStatus, EventType
from app.domain.rules import can_transition
from app.outbox.unit_of_work import Session, UnitOfWork
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.counter_repository import (
    TICKET_SEQUENCE,
    TICKET_SEQUENCE_FLOOR,
    CounterRepository,
    format_ticket_id,
)
from app.repositories.outbox_repository import OutboxRepository
from app.schemas.common import Page
from app.schemas.complaint import (
    ComplaintCreate,
    ComplaintDocument,
    ComplaintFilters,
    ComplaintRead,
    PageParams,
    StatusHistoryEntry,
    StatusUpdate,
)
from app.schemas.events import (
    ComplaintCreatedPayload,
    ComplaintStatusChangedPayload,
    OutboxEvent,
)
from app.schemas.user import CurrentUser
from app.services.triage_service import Triage, triage

logger = logging.getLogger(__name__)

TriageFn = Callable[[str], Awaitable[Triage]]


def normalize_ticket_id(ticket_id: str) -> str:
    """Citizens type IDs by hand: accept ' cv-1001 ' as 'CV-1001'."""
    return ticket_id.strip().upper()


class ComplaintService:
    def __init__(
        self,
        *,
        complaints: ComplaintRepository,
        outbox: OutboxRepository,
        counters: CounterRepository,
        uow: UnitOfWork,
        settings: Settings,
        triage_fn: TriageFn = triage,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._outbox = outbox
        self._counters = counters
        self._uow = uow
        self._max_attempts = settings.outbox_max_attempts
        self._triage = triage_fn
        self._clock = clock

    async def create(self, data: ComplaintCreate, owner: CurrentUser) -> ComplaintRead:
        # Slow external call and hot-counter increment stay OUTSIDE the
        # transaction to keep it short and conflict-free.
        result = await self._triage(data.description)
        sequence = await self._counters.next_sequence(TICKET_SEQUENCE, floor=TICKET_SEQUENCE_FLOOR)
        ticket_id = format_ticket_id(sequence)
        now = self._clock()

        complaint = ComplaintDocument(
            ticket_id=ticket_id,
            description=data.description,
            location=data.location,
            photo_url=data.photo_url,
            category=result.category,
            department=result.department,
            urgency=result.urgency,
            ai_summary=result.summary,
            status=ComplaintStatus.NEW,
            status_history=[StatusHistoryEntry(status=ComplaintStatus.NEW, at=now)],
            created_at=now,
            updated_at=now,
            version=1,
            owner_id=owner.id,
            owner_email=owner.email,
        )
        event = OutboxEvent.new(
            EventType.COMPLAINT_CREATED,
            ticket_id,
            ComplaintCreatedPayload(
                ticket_id=ticket_id,
                category=complaint.category,
                department=complaint.department,
                urgency=complaint.urgency,
                status=complaint.status,
                location=complaint.location,
                created_at=now,
                owner_email=owner.email,
            ),
            max_attempts=self._max_attempts,
            now=now,
        )

        async def work(session: Session) -> None:
            await self._complaints.insert(complaint, session=session)
            await self._outbox.add(event, session=session)

        await self._uow.run(work)
        logger.info(
            "complaint created ticket_id=%s category=%s urgency=%s owner_id=%s",
            ticket_id,
            complaint.category,
            complaint.urgency,
            owner.id,
        )
        return complaint.to_read()

    async def get(self, ticket_id: str, viewer: CurrentUser) -> ComplaintRead:
        """Owner or admin only. Anyone else gets the exact NotFound a missing
        ticket gets, so sequential ticket IDs can't be probed for existence."""
        ticket_id = normalize_ticket_id(ticket_id)
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None or not (viewer.is_admin or complaint.owner_id == viewer.id):
            raise self._not_found(ticket_id)
        return complaint.to_read()

    async def list_for_owner(self, owner: CurrentUser, page: PageParams) -> Page[ComplaintRead]:
        items, total = await asyncio.gather(
            self._complaints.search_by_owner(owner.id, limit=page.limit, offset=page.offset),
            self._complaints.count_by_owner(owner.id),
        )
        return Page[ComplaintRead](
            items=[item.to_read() for item in items],
            total=total,
            limit=page.limit,
            offset=page.offset,
        )

    async def list(self, filters: ComplaintFilters) -> Page[ComplaintRead]:
        items, total = await asyncio.gather(
            self._complaints.search(filters, limit=filters.limit, offset=filters.offset),
            self._complaints.count(filters),
        )
        return Page[ComplaintRead](
            items=[item.to_read() for item in items],
            total=total,
            limit=filters.limit,
            offset=filters.offset,
        )

    async def change_status(self, ticket_id: str, update: StatusUpdate) -> ComplaintRead:
        ticket_id = normalize_ticket_id(ticket_id)
        current = await self._require(ticket_id)

        if update.expected_version is not None and update.expected_version != current.version:
            raise ConcurrencyConflictError(
                f"Complaint {ticket_id} is at version {current.version}, "
                f"not {update.expected_version}; reload and retry"
            )
        if not can_transition(current.status, update.status):
            raise InvalidTransitionError(
                f"Cannot change status of {ticket_id} from '{current.status}' to '{update.status}'"
            )

        now = self._clock()

        async def work(session: Session) -> ComplaintDocument:
            # Compare-and-set on the status/version we validated against, so a
            # concurrent change can never produce a disallowed transition.
            updated = await self._complaints.update_status(
                ticket_id,
                update.status,
                now,
                expected_status=current.status,
                expected_version=current.version,
                session=session,
            )
            if updated is None:
                raise ConcurrencyConflictError(
                    f"Complaint {ticket_id} was modified concurrently; reload and retry"
                )
            await self._outbox.add(
                OutboxEvent.new(
                    EventType.COMPLAINT_STATUS_CHANGED,
                    ticket_id,
                    ComplaintStatusChangedPayload(
                        ticket_id=ticket_id,
                        from_status=current.status,
                        to_status=update.status,
                        department=updated.department,
                        urgency=updated.urgency,
                        version=updated.version,
                        changed_at=now,
                    ),
                    max_attempts=self._max_attempts,
                    now=now,
                ),
                session=session,
            )
            return updated

        updated = await self._uow.run(work)
        logger.info(
            "complaint status changed ticket_id=%s from=%s to=%s version=%d",
            ticket_id,
            current.status,
            update.status,
            updated.version,
        )
        return updated.to_read()

    async def _require(self, ticket_id: str) -> ComplaintDocument:
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None:
            raise self._not_found(ticket_id)
        return complaint

    @staticmethod
    def _not_found(ticket_id: str) -> NotFoundError:
        return NotFoundError(f"Complaint {ticket_id} not found")
