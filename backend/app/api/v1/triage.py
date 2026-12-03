"""AI triage preview before submitting. No sign-in; rate limited per device."""

from fastapi import APIRouter

from app.api.deps import DeviceIdDep, OptionalUserDep, TriagePreviewServiceDep
from app.schemas.common import ErrorResponse
from app.schemas.triage import TriagePreviewRead, TriagePreviewRequest

router = APIRouter(prefix="/triage", tags=["triage"])


@router.post(
    "/preview",
    response_model=TriagePreviewRead,
    responses={
        422: {"description": "Description shorter than 20 or longer than 2000 characters"},
        429: {
            "model": ErrorResponse,
            "description": "RATE_LIMITED (see the Retry-After header); submit still triages",
        },
    },
    summary="Preview the AI triage of a description (reused on submit via previewId)",
)
async def preview_triage(
    payload: TriagePreviewRequest,
    service: TriagePreviewServiceDep,
    device_id: DeviceIdDep,
    user: OptionalUserDep,
) -> TriagePreviewRead:
    return await service.preview(
        payload.description, device_id=device_id, user_id=user.id if user else None
    )
