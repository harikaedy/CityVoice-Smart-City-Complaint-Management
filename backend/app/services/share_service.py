"""Share links (spec §7.2): the owner creates or revokes a read-only link;
anyone with the token sees a deliberately limited view of the complaint."""

import logging
import secrets

from app.core.clock import Clock, utcnow
from app.core.errors import NotFoundError
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.share_link_repository import ShareLinkRepository
from app.schemas.complaint import ComplaintDocument
from app.schemas.share import ShareLinkDocument, ShareLinkRead, SharedComplaintRead
from app.schemas.user import CurrentUser
from app.services.complaint_service import normalize_ticket_id

logger = logging.getLogger(__name__)

_LINK_NOT_FOUND = "This share link doesn't exist or was revoked"


def new_share_token() -> str:
    """128 random bits, URL-safe."""
    return secrets.token_urlsafe(16)


class ShareService:
    def __init__(
        self,
        *,
        complaints: ComplaintRepository,
        links: ShareLinkRepository,
        clock: Clock = utcnow,
    ) -> None:
        self._complaints = complaints
        self._links = links
        self._clock = clock

    async def _owned(self, ticket_id: str, owner: CurrentUser) -> ComplaintDocument:
        """Owner only: anyone else (admins included) gets the 404 a missing
        ticket gets, so ticket IDs can't be probed."""
        complaint = await self._complaints.get_by_ticket_id(ticket_id)
        if complaint is None or complaint.owner_id != owner.id:
            raise NotFoundError(f"Complaint {ticket_id} not found")
        return complaint

    async def create(self, ticket_id: str, owner: CurrentUser) -> ShareLinkRead:
        ticket_id = normalize_ticket_id(ticket_id)
        await self._owned(ticket_id, owner)
        link = await self._links.get_or_create_active(
            ShareLinkDocument(
                token=new_share_token(),
                ticket_id=ticket_id,
                owner_id=owner.id,
                created_at=self._clock(),
            )
        )
        logger.info("share link active ticket_id=%s owner_id=%s", ticket_id, owner.id)
        return ShareLinkRead(token=link.token, created_at=link.created_at)

    async def revoke(self, ticket_id: str, owner: CurrentUser) -> None:
        ticket_id = normalize_ticket_id(ticket_id)
        await self._owned(ticket_id, owner)
        revoked = await self._links.revoke(ticket_id, self._clock())
        logger.info("share link revoked ticket_id=%s count=%d", ticket_id, revoked)

    async def view(self, token: str) -> SharedComplaintRead:
        link = await self._links.get_active_by_token(token)
        if link is None:
            raise NotFoundError(_LINK_NOT_FOUND)
        complaint = await self._complaints.get_by_ticket_id(link.ticket_id)
        if complaint is None:
            raise NotFoundError(_LINK_NOT_FOUND)
        # Built field by field: nothing outside this list can leak.
        return SharedComplaintRead(
            ticket_id=complaint.ticket_id,
            category=complaint.category,
            department=complaint.department,
            urgency=complaint.urgency,
            status=complaint.status,
            status_history=complaint.status_history,
            area_name=complaint.area_name,
            created_at=complaint.created_at,
        )
