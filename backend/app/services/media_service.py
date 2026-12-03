"""Complaint photos: validate, strip metadata, store, and record the upload.

Checks run in this order (the size check happens in the API layer, before the
body is read in full):

1. magic bytes: JPEG, PNG or WebP. The file name and the client MIME type are
   never trusted -> 415 PHOTO_UNSUPPORTED_TYPE.
2. Pillow opens and fully decodes the image -> 422 PHOTO_INVALID.
3. Re-encode to JPEG (quality 85), longest side capped at 2048 px. Re-encoding
   writes a new file from pixels only, so every metadata block is dropped,
   including GPS EXIF. The original bytes are never stored.
4. Upload the re-encoded bytes through the image store, then record the upload
   in `media_uploads` (owner, publicId, dimensions) so it can be attached once.
"""

import logging
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from typing import Literal

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import PhotoInvalidError, PhotoUnsupportedTypeError
from app.repositories.media_repository import UNUSED_UPLOAD_TTL, MediaRepository
from app.schemas.media import PhotoUploadRead
from app.schemas.user import CurrentUser
from app.services.image_store import ImageStore

logger = logging.getLogger(__name__)

MAX_SIDE_PX = 2048
JPEG_QUALITY = 85
# Decoded size cap, checked from the header before any pixel is decoded.
# A 5 MB PNG can declare far more pixels than that (a decompression bomb).
MAX_PIXELS = 60_000_000
# Allowance for multipart framing (boundaries, part headers) on top of the file.
MULTIPART_OVERHEAD_BYTES = 64 * 1024

SniffedFormat = Literal["JPEG", "PNG", "WEBP"]


def sniff_format(raw: bytes) -> SniffedFormat | None:
    """Identify the format from magic bytes only."""
    if raw.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "WEBP"
    return None


@dataclass(frozen=True)
class PreparedPhoto:
    data: bytes
    width: int
    height: int


def _to_rgb(image: Image.Image) -> Image.Image:
    """JPEG has no alpha: transparent areas are flattened onto white."""
    has_alpha = image.mode in {"RGBA", "LA"} or (
        image.mode == "P" and "transparency" in image.info
    )
    if has_alpha:
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    return image.convert("RGB")


def prepare_photo(raw: bytes) -> PreparedPhoto:
    """Validate and re-encode an uploaded image. Pure: no I/O.

    Raises `PhotoUnsupportedTypeError` (415) for a non-image by magic bytes and
    `PhotoInvalidError` (422) for anything Pillow cannot open or decode.
    """
    if sniff_format(raw) is None:
        raise PhotoUnsupportedTypeError("Upload a JPEG, PNG or WebP photo")

    try:
        image = Image.open(BytesIO(raw))
        if image.format not in {"JPEG", "PNG", "WEBP"}:
            raise PhotoInvalidError("The file is not a readable photo")
        if image.width * image.height > MAX_PIXELS:
            raise PhotoInvalidError("The photo is too large in pixels")
        # Full decode: a truncated or corrupt file fails here, not later.
        image.load()
    except PhotoInvalidError:
        raise
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        OSError,
        SyntaxError,
        ValueError,
    ) as exc:
        raise PhotoInvalidError("The file is not a readable photo") from exc

    try:
        # Apply the EXIF orientation first, because the metadata is about to go.
        upright = ImageOps.exif_transpose(image)
        rgb = _to_rgb(upright)
        rgb.thumbnail((MAX_SIDE_PX, MAX_SIDE_PX), Image.Resampling.LANCZOS)
        out = BytesIO()
        # Only pixels are passed on: no `exif=`, `icc_profile=` or `info` copy.
        rgb.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    except (OSError, SyntaxError, ValueError) as exc:
        raise PhotoInvalidError("The file is not a readable photo") from exc
    return PreparedPhoto(data=out.getvalue(), width=rgb.width, height=rgb.height)


class MediaService:
    def __init__(
        self,
        *,
        store: ImageStore,
        media: MediaRepository,
        settings: Settings,
        clock: Clock = utcnow,
    ) -> None:
        self._store = store
        self._media = media
        self._folder = settings.cloudinary_folder
        self._clock = clock

    async def upload_complaint_photo(self, raw: bytes, owner: CurrentUser) -> PhotoUploadRead:
        photo = prepare_photo(raw)
        folder = f"{self._folder}/{owner.id}"
        stored = await self._store.upload(photo.data, folder=folder)

        now: datetime = self._clock()
        await self._media.insert(
            image=stored,
            owner_id=owner.id,
            byte_count=len(photo.data),
            created_at=now,
            expire_at=now + UNUSED_UPLOAD_TTL,
        )
        logger.info("complaint photo stored owner_id=%s bytes=%d", owner.id, len(photo.data))
        return PhotoUploadRead(
            public_id=stored.public_id,
            url=stored.url,
            width=stored.width,
            height=stored.height,
        )
