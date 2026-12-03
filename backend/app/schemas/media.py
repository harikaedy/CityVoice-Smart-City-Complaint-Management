"""Photo upload shapes: the stored image and the upload response."""

from dataclasses import dataclass

from app.schemas.common import CamelModel


@dataclass(frozen=True)
class StoredImage:
    """What the image store returns after a successful upload."""

    public_id: str
    url: str
    width: int
    height: int


class PhotoUploadRead(CamelModel):
    """`POST /api/v1/media/complaint-photo` -> `{publicId, url, width, height}`."""

    public_id: str
    url: str
    width: int
    height: int
