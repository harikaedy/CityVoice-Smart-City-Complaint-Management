"""Share links: the owner creates/revokes; anyone with the token reads a
limited view (no description, summary, owner, photo or coordinates)."""

from typing import Annotated

from fastapi import APIRouter, Path, Response, status

from app.api.deps import CurrentUserDep, ShareServiceDep
from app.schemas.common import ErrorResponse
from app.schemas.share import ShareLinkRead, SharedComplaintRead

router = APIRouter(tags=["share"])

TicketId = Annotated[str, Path(min_length=1, max_length=32, examples=["CV-1001"])]
Token = Annotated[str, Path(min_length=1, max_length=64)]

_OWNER_ONLY = {
    401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"},
    404: {"model": ErrorResponse, "description": "Not found (or not your complaint)"},
}


@router.post(
    "/complaints/{ticket_id}/share",
    response_model=ShareLinkRead,
    responses=_OWNER_ONLY,
    summary="Create (or return the existing) share link (owner only)",
)
async def create_share_link(
    ticket_id: TicketId, user: CurrentUserDep, service: ShareServiceDep
) -> ShareLinkRead:
    return await service.create(ticket_id, user)


@router.delete(
    "/complaints/{ticket_id}/share",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_OWNER_ONLY,
    summary="Revoke the share link; the old URL stops working (owner only)",
)
async def revoke_share_link(
    ticket_id: TicketId, user: CurrentUserDep, service: ShareServiceDep
) -> Response:
    await service.revoke(ticket_id, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/share/{token}",
    response_model=SharedComplaintRead,
    responses={404: {"model": ErrorResponse, "description": "Unknown or revoked link"}},
    summary="Public read-only view of a shared complaint",
)
async def get_shared_complaint(token: Token, service: ShareServiceDep) -> SharedComplaintRead:
    return await service.view(token)
