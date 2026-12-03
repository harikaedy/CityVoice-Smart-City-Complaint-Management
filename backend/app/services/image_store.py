"""Where re-encoded complaint photos are stored (Cloudinary).

`ImageStore` is the seam the tests stub. The Cloudinary implementation signs
every upload server-side with the API secret, which never leaves the process.
Credentials are passed per call, so the SDK's global configuration is untouched.
"""

import asyncio
import io
import logging
from dataclasses import dataclass
from typing import Any, Protocol

import cloudinary.uploader

from app.core.config import Settings
from app.core.errors import MediaNotConfiguredError, PhotoUploadFailedError
from app.schemas.media import StoredImage

logger = logging.getLogger(__name__)

UPLOAD_TIMEOUT_SECONDS = 30


class ImageStore(Protocol):
    async def upload(self, data: bytes, *, folder: str) -> StoredImage: ...


@dataclass(frozen=True)
class CloudinaryCredentials:
    cloud_name: str
    api_key: str
    api_secret: str


def cloudinary_credentials(settings: Settings) -> CloudinaryCredentials | None:
    """The Cloudinary credentials, or None when any of the three is missing."""
    secret = settings.cloudinary_api_secret
    if not (settings.cloudinary_cloud_name and settings.cloudinary_api_key and secret):
        return None
    return CloudinaryCredentials(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=secret.get_secret_value(),
    )


class CloudinaryImageStore:
    def __init__(self, credentials: CloudinaryCredentials) -> None:
        self._credentials = credentials

    async def upload(self, data: bytes, *, folder: str) -> StoredImage:
        try:
            result = await asyncio.to_thread(self._upload_sync, data, folder)
        except Exception as exc:
            # The SDK error text can echo request details; log the type only.
            logger.error("photo upload to storage failed error=%s", type(exc).__name__)
            raise PhotoUploadFailedError("The photo could not be stored, please retry") from exc
        return StoredImage(
            public_id=str(result["public_id"]),
            url=str(result["secure_url"]),
            width=int(result["width"]),
            height=int(result["height"]),
        )

    def _upload_sync(self, data: bytes, folder: str) -> dict[str, Any]:
        creds = self._credentials
        result: dict[str, Any] = cloudinary.uploader.upload(
            io.BytesIO(data),
            folder=folder,
            resource_type="image",
            unique_filename=True,
            use_filename=False,
            overwrite=False,
            cloud_name=creds.cloud_name,
            api_key=creds.api_key,
            api_secret=creds.api_secret,
            timeout=UPLOAD_TIMEOUT_SECONDS,
        )
        return result


class UnconfiguredImageStore:
    """Used when the Cloudinary settings are missing: every upload is a 503."""

    async def upload(self, data: bytes, *, folder: str) -> StoredImage:
        raise MediaNotConfiguredError("Photo uploads are not configured on this server")
