"""Complaint use cases. Each state change commits together with its outbox
event in one unit of work; nothing here talks to Motor directly."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import timedelta, timezone

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import (
    ConcurrencyConflictError,
    IdempotencyKeyReusedError,
    InvalidTransitionError,
    NotFoundError,
    PhotoNotFoundError,
    ServiceUnavailableError,
)
from app.domain.enums import ComplaintStatus, EventType
from app.domain.public_listing import haversine_km, sort_rows
from app.domain.rules import can_transition
from app.outbox.unit_of_work import Session, UnitOfWork
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.media_repository import UNUSED_UPLOAD_TTL, MediaRepository
from app.repositories.counter_repository import (
    TICKET_SEQUENCE,
    TICKET_SEQUENCE_FLOOR,
    CounterRepository,
    format_ticket_id,
)
from app.repositories.idempotency_repository import (
    IdempotencyKeyTakenError,
    IdempotencyRepository,
)
from app.repositories.outbox_repository import OutboxRepository
from app.repositories.triage_preview_repository import TriagePreviewRepository
from app.schemas.common import Page
from app.schemas.complaint import (
    ComplaintCreate,
    ComplaintDocument,
    ComplaintFilters,
    ComplaintPhoto,
    ComplaintRead,
    MyComplaintsParams,
    StatusHistoryEntry,
    StatusUpdate,
    TriageState,
)
from app.schemas.events import (
    ComplaintCreatedPayload,
    ComplaintStatusChangedPayload,
    ComplaintTriageRequestedPayload,
    OutboxEvent,
)
from app.schemas.idempotency import IdempotencyRecord, request_hash
from app.schemas.public_complaint import PublicComplaintFilters, PublicComplaintRead
from app.schemas.triage import description_hash
from app.schemas.user import CurrentUser
from app.services.geo_service import GeoService
from app.services.triage_preview_service import timed_triage
from app.services.triage_service import Triage, triage

logger = logging.getLogger(__name__)

TriageFn = Callable[[str], Awaitable[Triage]]
# The status email quotes the first part of the complaint, no more.
STATUS_EMAIL_DESCRIPTION_CHARS = 280


def normalize_ticket_id(ticket_id: str) -> str:
    """Citizens type IDs by hand: accept ' cv-1001 ' as 'CV-1001'."""
    return ticket_id.strip().upper()


@dataclass(frozen=True)
class CreateOutcome:
    """Result of `create`: `replayed` is True when an `Idempotency-Key` matched
    an earlier submission and the original complaint is returned (HTTP 200)."""

    complaint: ComplaintRead
    replayed: bool = False


def _public_read(row: dict[str, object]) -> PublicComplaintRead:
    """A public list row from a projected document. Never the point itself."""
    return PublicComplaintRead.model_validate(
        {
            "ticketId": row["ticketId"],
            "category": row["category"],
            "department": row["department"],
            "urgency": row["urgency"],
            "status": row["status"],
            "areaName": row.get("areaName"),
            "createdAt": row["createdAt"],
            "approxLocation": bool(row.get("coordinates")),
            "distanceKm": row.get("distanceKm"),
        }
    )


class ComplaintService:
    def __init__(
        self,
        *,
        complaints: ComplaintRepository,
        outbox: OutboxRepository,
        counters: CounterRepository,
        idempotency: IdempotencyRepository,
        uow: UnitOfWork,
        settings: Settings,
        media: MediaRepository,
        previews: TriagePreviewRepository | None = None,
        geo: GeoService | None = None,
        triage_fn: TriageFn = triage,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._outbox = outbox
        self._counters = counters
        self._idempotency = idempotency
        self._uow = uow
        self._media = media
        self._previews = previews
        self._geo = geo
        self._preview_ttl = timedelta(minutes=settings.triage_preview_ttl_minutes)
        self._geocode_timeout = settings.complaint_geocode_timeout_seconds
        self._max_attempts = settings.outbox_max_attempts
        self._retriage_max_attempts = settings.retriage_max_attempts
        self._triage = triage_fn
        self._clock = clock

    async def _triage_for(self, data: ComplaintCreate) -> tuple[Triage, int | None]:
        """Reuse the stored preview when `previewId` matches this exact
        description (unexpired, AI result); otherwise triage now."""
        if data.preview_id is not None and self._previews is not None:
            preview = await self._previews.get_reusable(
                data.preview_id,
                description_hash(data.description),
                since=self._clock() - self._preview_ttl,
            )
            if preview is not None:
                stored = preview.triage
                logger.info("complaint triage reused preview_id=%s", preview.preview_id)
                return (
                    Triage(
                        category=stored.category,
                        department=stored.department,
                        urgency=stored.urgency,
                        summary=stored.summary,
                        source=stored.source,
                        provider=stored.provider,
                    ),
                    stored.latency_ms,
                )
            logger.info("complaint preview not reusable; triaging (preview_id given)")
        return await timed_triage(self._triage, data.description)

    async def _area_name(self, data: ComplaintCreate) -> str | None:
        if data.coordinates is None or self._geo is None:
            return None
        return await self._geo.area_name_best_effort(
            data.coordinates.lat, data.coordinates.lng, timeout=self._geocode_timeout
        )

    async def create(
        self,
        data: ComplaintCreate,
        owner: CurrentUser,
        *,
        idempotency_key: str | None = None,
    ) -> CreateOutcome:
        """Create a complaint. With an `idempotency_key`, a repeat of the same
        request returns the original complaint (`replayed=True`) and a reuse
        of the key with a different body raises `IdempotencyKeyReusedError`."""
        body_hash: str | None = None
        if idempotency_key is not None:
            body_hash = request_hash(data)
            # Before triage: a plain retry costs neither a model call nor a ticket number.
            replay = await self._replay(owner, idempotency_key, body_hash)
            if replay is not None:
                return replay

        # Checked before triage so a bad photo id costs no AI call. The claim
        # itself is repeated inside the transaction (compare-and-set).
        photo: ComplaintPhoto | None = None
        if data.photo_public_id is not None:
            upload = await self._media.get_unused(data.photo_public_id, owner.id)
            if upload is None:
                raise PhotoNotFoundError("That photo is not available to attach; upload it again")
            photo = ComplaintPhoto(
                url=upload.url,
                public_id=upload.public_id,
                width=upload.width,
                height=upload.height,
            )

        # Slow external calls and hot-counter increment stay OUTSIDE the
        # transaction to keep it short and conflict-free.
        (result, latency_ms), area_name = await asyncio.gather(
            self._triage_for(data), self._area_name(data)
        )
        sequence = await self._counters.next_sequence(TICKET_SEQUENCE, floor=TICKET_SEQUENCE_FLOOR)
        ticket_id = format_ticket_id(sequence)
        now = self._clock()
        deferred = result.source == "fallback"

        complaint = ComplaintDocument(
            ticket_id=ticket_id,
            description=data.description,
            location=data.location,
            photo_url=data.photo_url,
            photo=photo,
            category=result.category,
            department=result.department,
            urgency=result.urgency,
            ai_summary=result.summary,
            status=ComplaintStatus.NEW,
            status_history=[StatusHistoryEntry(status=ComplaintStatus.NEW, at=now)],
            created_at=now,
            updated_at=now,
            triage=TriageState(
                source=result.source,
                provider=result.provider,
                pending=deferred,
                attempts=0,
                updated_at=now,
                latency_ms=latency_ms,
            ),
            coordinates=data.coordinates,
            location_source=data.location_source,
            version=1,
            owner_id=owner.id,
            owner_email=owner.email,
            owner_name=owner.name,
            area_name=area_name,
        )
        events = [
            OutboxEvent.new(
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
        ]
        if deferred:
            # AI was unavailable: ask the relay to retry triage, committed
            # atomically with the complaint so the request can't be lost.
            events.append(
                OutboxEvent.new(
                    EventType.COMPLAINT_TRIAGE_REQUESTED,
                    ticket_id,
                    ComplaintTriageRequestedPayload(ticket_id=ticket_id),
                    max_attempts=self._retriage_max_attempts,
                    now=now,
                )
            )
        record = (
            IdempotencyRecord(
                owner_id=owner.id,
                key=idempotency_key,
                request_hash=body_hash,
                ticket_id=ticket_id,
                created_at=now,
            )
            if idempotency_key is not None and body_hash is not None
            else None
        )

        async def work(session: Session) -> None:
            # The photo claim goes FIRST: zero matches means nothing is written.
            if photo is not None and not await self._media.claim(
                photo.public_id, owner.id, ticket_id, session=session
            ):
                raise PhotoNotFoundError("That photo is not available to attach; upload it again")
            try:
                # The idempotency record goes next: a concurrent retry with the
                # same key then fails on its unique index before writing anything,
                # even in degraded (non-transactional) mode.
                if record is not None:
                    await self._idempotency.insert(record, session=session)
                try:
                    await self._complaints.insert(complaint, session=session)
                except Exception:
                    if record is not None and session is None:
                        # Degraded mode has no rollback: release the key so the
                        # client's retry can create the complaint.
                        await self._release_key(owner, record.key)
                    raise
                for event in events:
                    await self._outbox.add(event, session=session)
            except Exception:
                if photo is not None and session is None:
                    await self._release_photo(photo.public_id, ticket_id)
                raise

        try:
            await self._uow.run(work)
        except IdempotencyKeyTakenError:
            # A concurrent request with the same key committed first.
            if idempotency_key is None or body_hash is None:  # pragma: no cover - no record
                raise
            replay = await self._replay(owner, idempotency_key, body_hash)
            if replay is None:  # its record expired or was released meanwhile
                raise ServiceUnavailableError(
                    "A submission with this Idempotency-Key is in progress; retry shortly"
                ) from None
            return replay

        logger.info(
            "complaint created ticket_id=%s category=%s urgency=%s triage_source=%s "
            "triage_provider=%s owner_id=%s",
            ticket_id,
            complaint.category,
            complaint.urgency,
            result.source,
            result.provider,
            owner.id,
        )
        if deferred:
            logger.warning("triage deferred ticket_id=%s (AI unavailable, fallback used)", ticket_id)
        return CreateOutcome(complaint.to_read())

    async def _replay(
        self, owner: CurrentUser, key: str, body_hash: str
    ) -> CreateOutcome | None:
        """The original complaint for `(owner, key)`, or None if the key is new."""
        record = await self._idempotency.get(owner.id, key)
        if record is None:
            return None
        if record.request_hash != body_hash:
            raise IdempotencyKeyReusedError(
                "This Idempotency-Key was already used for a different complaint; "
                "use a new key for a new submission"
            )
        complaint = await self._complaints.get_by_ticket_id(record.ticket_id)
        if complaint is None:
            # Degraded mode only: the record is written before the complaint,
            # so the first request is still in flight (or crashed mid-way).
            logger.warning(
                "idempotency record without complaint ticket_id=%s owner_id=%s",
                record.ticket_id,
                owner.id,
            )
            raise ServiceUnavailableError(
                "A submission with this Idempotency-Key is in progress; retry shortly"
            )
        logger.info(
            "complaint create replayed ticket_id=%s owner_id=%s", record.ticket_id, owner.id
        )
        return CreateOutcome(complaint.to_read(), replayed=True)

    async def _release_photo(self, public_id: str, ticket_id: str) -> None:
        """Degraded mode only: give the photo back so it can be attached again."""
        try:
            await self._media.release(
                public_id, ticket_id, expire_at=self._clock() + UNUSED_UPLOAD_TTL
            )
        except Exception as exc:  # the original failure is what matters
            logger.warning(
                "could not release photo claim ticket_id=%s error=%s",
                ticket_id,
                type(exc).__name__,
            )

    async def _release_key(self, owner: CurrentUser, key: str) -> None:
        try:
            await self._idempotency.delete(owner.id, key)
        except Exception as exc:  # the original failure is what matters
            logger.warning(
                "could not release idempotency key owner_id=%s error=%s",
                owner.id,
                type(exc).__name__,
            )

    async def get(self, ticket_id: str, viewer: CurrentUser) -> ComplaintRead:
        """Owner or admin only. Anyone else gets the exact NotFound a missing
        ticket gets, so sequential ticket IDs can't be probed for existence."""
        ticket_id = normalize_ticket_id(ticket_id)
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None or not (viewer.is_admin or complaint.owner_id == viewer.id):
            raise self._not_found(ticket_id)
        return complaint.to_read()

    async def list_for_owner(
        self, owner: CurrentUser, page: MyComplaintsParams
    ) -> Page[ComplaintRead]:
        statuses = page.statuses
        items, total = await asyncio.gather(
            self._complaints.search_by_owner(
                owner.id, limit=page.limit, offset=page.offset, statuses=statuses
            ),
            self._complaints.count_by_owner(owner.id, statuses=statuses),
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

    async def list_public(self, filters: PublicComplaintFilters) -> Page[PublicComplaintRead]:
        """The public list (no sign-in). Safe fields only.

        Near-me: the database narrows to a bounding box, then the exact circle
        check, sort and paging happen here, so the distance is exact.
        """
        if not filters.is_near or filters.lat is None or filters.lng is None:
            rows, total = await asyncio.gather(
                self._complaints.search_public(filters),
                self._complaints.count_public(filters),
            )
            return Page[PublicComplaintRead](
                items=[_public_read(row) for row in rows],
                total=total,
                limit=filters.limit,
                offset=filters.offset,
            )

        in_range: list[dict[str, object]] = []
        for row in await self._complaints.near_candidates(filters):
            point = row.get("coordinates")
            if not point:
                continue
            distance = haversine_km(filters.lat, filters.lng, point["lat"], point["lng"])
            if distance > filters.radius_km:
                continue
            created = row["createdAt"]
            if created.tzinfo is None:  # a naive read: Mongo stores UTC
                created = created.replace(tzinfo=timezone.utc)
            in_range.append({**row, "createdAt": created, "distanceKm": round(distance, 3)})

        ordered = sort_rows(in_range, filters.sort)
        page = ordered[filters.offset : filters.offset + filters.limit]
        return Page[PublicComplaintRead](
            items=[_public_read(row) for row in page],
            total=len(ordered),
            limit=filters.limit,
            offset=filters.offset,
        )

    async def change_status(
        self, ticket_id: str, update: StatusUpdate, actor: CurrentUser
    ) -> ComplaintRead:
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
                        owner_email=current.owner_email,
                        owner_name=current.owner_name,
                        category=current.category,
                        ai_summary=current.ai_summary,
                        description=current.description[:STATUS_EMAIL_DESCRIPTION_CHARS],
                        location=current.location,
                        photo_url=current.photo.url if current.photo is not None else None,
                        actor_email=actor.email,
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
