"""Complaint photo upload. Signed in only; rate limited per user.

The size limit is enforced while the body streams in: a declared
Content-Length over the limit is refused before any byte is read, and an
undeclared (chunked) body is cut off as soon as it passes the limit. Only then
is the multipart form parsed, so an oversized upload never reaches memory or
disk in full.
"""

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Request, status
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.api.deps import CurrentUserDep, MediaServiceDep, SettingsDep, limit_upload
from app.core.errors import PhotoInvalidError, PhotoTooLargeError
from app.schemas.common import ErrorResponse
from app.schemas.media import PhotoUploadRead
from app.services.media_service import MULTIPART_OVERHEAD_BYTES

router = APIRouter(prefix="/media", tags=["media"])

_FILE_FIELD = "file"


async def read_photo_file(request: Request, max_bytes: int) -> bytes:
    """The bytes of the `file` part, read with the size limit enforced on the way in."""
    content_type = request.headers.get("content-type", "")
    if not content_type.lower().startswith("multipart/form-data"):
        raise PhotoInvalidError(f'Send the photo as multipart/form-data in a "{_FILE_FIELD}" field')

    limit = max_bytes + MULTIPART_OVERHEAD_BYTES
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise PhotoTooLargeError(f"Photos must be {max_bytes // (1024 * 1024)} MB or smaller")

    received = 0

    async def bounded_stream() -> AsyncIterator[bytes]:
        nonlocal received
        async for chunk in request.stream():
            received += len(chunk)
            if received > limit:
                raise PhotoTooLargeError(f"Photos must be {max_bytes // (1024 * 1024)} MB or smaller")
            yield chunk

    try:
        form = await MultiPartParser(request.headers, bounded_stream()).parse()
    except MultiPartException as exc:
        raise PhotoInvalidError(f'Send the photo as a multipart "{_FILE_FIELD}" field') from exc

    try:
        part = form.get(_FILE_FIELD)
        if not isinstance(part, UploadFile):
            raise PhotoInvalidError(f'Send the photo as a multipart "{_FILE_FIELD}" field')
        data = await part.read(max_bytes + 1)
    finally:
        await form.close()
    if len(data) > max_bytes:
        raise PhotoTooLargeError(f"Photos must be {max_bytes // (1024 * 1024)} MB or smaller")
    return data


_UPLOAD_RESPONSES = {
    401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"},
    413: {"model": ErrorResponse, "description": "PHOTO_TOO_LARGE"},
    415: {"model": ErrorResponse, "description": "PHOTO_UNSUPPORTED_TYPE (not JPEG, PNG or WebP)"},
    422: {"model": ErrorResponse, "description": "PHOTO_INVALID (not a readable photo)"},
    429: {"model": ErrorResponse, "description": "RATE_LIMITED (see Retry-After)"},
    502: {"model": ErrorResponse, "description": "PHOTO_UPLOAD_FAILED (storage rejected the upload)"},
    503: {"model": ErrorResponse, "description": "MEDIA_NOT_CONFIGURED"},
}


@router.post(
    "/complaint-photo",
    response_model=PhotoUploadRead,
    status_code=status.HTTP_201_CREATED,
    responses=_UPLOAD_RESPONSES,
    dependencies=[Depends(limit_upload)],
    summary="Upload a complaint photo (signed in). Attach it on submit with photoPublicId.",
)
async def upload_complaint_photo(
    request: Request,
    user: CurrentUserDep,
    service: MediaServiceDep,
    settings: SettingsDep,
) -> PhotoUploadRead:
    raw = await read_photo_file(request, settings.upload_max_bytes)
    return await service.upload_complaint_photo(raw, owner=user)

