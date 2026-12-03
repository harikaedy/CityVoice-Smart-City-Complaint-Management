"""Fakes and helpers shared by the API tests (no network anywhere)."""

import io
import json
from typing import Any

import httpx
from PIL import Image

from app.core.config import Settings
from app.core.errors import GeocodingUnavailableError, PhotoUploadFailedError
from app.outbox.handlers import build_default_registry
from app.outbox.relay import OutboxRelay
from app.schemas.media import StoredImage
from app.services.email.base import EmailDeliveryError, EmailMessage

ADMIN_EMAIL = "admin@example.com"
API = "/api/v1"
DESCRIPTION = "Sewage overflowing near the school gate for three days now."


class FakeAI:
    """The fake provider's behaviour: answers with `answer`, fails when it's None."""

    def __init__(self) -> None:
        self.calls = 0
        self.answer: dict[str, str] | None = {
            "category": "Drainage & Sewage",
            "urgency": "Critical",
            "summary": "Sewage overflow near school",
        }

    def __call__(self, provider: Any, description: str) -> str:
        self.calls += 1
        if self.answer is None:
            raise RuntimeError("AI down (test)")
        return json.dumps(self.answer)


class FakeGeocoder:
    """Stands in for Nominatim; `fail=True` simulates an outage."""

    def __init__(self) -> None:
        self.calls: list[tuple[float, float]] = []
        self.fail = False
        self.answer: dict[str, Any] = {
            "display_name": "Jones Road, Saidapet, Chennai, Tamil Nadu, 600015, India",
            "address": {
                "road": "Jones Road",
                "suburb": "Saidapet",
                "city": "Chennai",
                "state": "Tamil Nadu",
            },
        }

        self.search_calls: list[tuple[str, str, int]] = []
        self.search_answer: list[dict[str, Any]] = [
            {
                "lat": "13.0213",
                "lon": "80.2231",
                "display_name": "Saidapet, Chennai, Tamil Nadu, 600015, India",
                "address": {"suburb": "Saidapet", "city": "Chennai", "state": "Tamil Nadu"},
            },
            {
                # Well outside the Tamil Nadu bounding box (Bengaluru is inside it).
                "lat": "17.3850",
                "lon": "78.4867",
                "display_name": "Hyderabad, Telangana, India",
                "address": {"city": "Hyderabad", "state": "Telangana"},
            },
        ]

    async def reverse(self, lat: float, lng: float) -> dict[str, Any]:
        self.calls.append((lat, lng))
        if self.fail:
            raise GeocodingUnavailableError("geocoder down (test)")
        return self.answer

    async def search(self, query: str, lang: str, limit: int) -> list[dict[str, Any]]:
        self.search_calls.append((query, lang, limit))
        if self.fail:
            raise GeocodingUnavailableError("geocoder down (test)")
        return self.search_answer


class FakeRedirects:
    """Stands in for one-hop GETs of Maps short links: url -> (status, Location)."""

    def __init__(self) -> None:
        self.routes: dict[str, tuple[int, str | None]] = {}
        self.calls: list[str] = []

    async def fetch(self, url: str) -> tuple[int, str | None]:
        self.calls.append(url)
        return self.routes.get(url, (404, None))


async def sign_in(client: httpx.AsyncClient, email: str) -> dict[str, Any]:
    response = await client.post(f"{API}/auth/dev-login", json={"email": email})
    assert response.status_code == 200, response.text
    return response.json()


async def file_complaint(
    client: httpx.AsyncClient, description: str = DESCRIPTION, **extra: Any
) -> dict[str, Any]:
    body = {"description": description, "location": "Jones Road, Saidapet", **extra}
    response = await client.post(f"{API}/complaints", json=body)
    assert response.status_code == 201, response.text
    return response.json()


class FakeImageStore:
    """Stands in for Cloudinary: keeps the uploaded bytes, returns a fake URL.
    `fail=True` simulates a storage outage."""

    def __init__(self) -> None:
        self.uploads: list[tuple[bytes, str]] = []
        self.fail = False

    async def upload(self, data: bytes, *, folder: str) -> StoredImage:
        if self.fail:
            raise PhotoUploadFailedError("storage down (test)")
        self.uploads.append((data, folder))
        with Image.open(io.BytesIO(data)) as image:
            width, height = image.size
        public_id = f"{folder}/photo{len(self.uploads)}"
        return StoredImage(
            public_id=public_id,
            url=f"https://res.cloudinary.com/test-cloud/image/upload/v1/{public_id}.jpg",
            width=width,
            height=height,
        )


class FakeEmailSender:
    """Records every message. `fail_for` makes sends to those addresses raise."""

    def __init__(self) -> None:
        self.sent: list[EmailMessage] = []
        self.fail_for: set[str] = set()

    async def send(self, message: EmailMessage) -> None:
        if message.to in self.fail_for:
            raise EmailDeliveryError("provider down (test)")
        self.sent.append(message)


def make_jpeg(
    size: tuple[int, int] = (64, 48), *, gps: bool = False, mode: str = "RGB"
) -> bytes:
    """A small JPEG; with `gps=True` it carries a GPS EXIF block."""
    image = Image.new(mode, size, (200, 30, 30) if mode == "RGB" else 0)
    out = io.BytesIO()
    if gps:
        exif = Image.Exif()
        location = exif.get_ifd(0x8825)  # GPS IFD
        location[1] = "N"
        location[2] = (13.0, 2.0, 0.0)
        location[3] = "E"
        location[4] = (80.0, 13.0, 0.0)
        image.save(out, format="JPEG", exif=exif.tobytes())
    else:
        image.save(out, format="JPEG")
    return out.getvalue()


async def run_relay(
    db: Any, settings: Settings, *, email_sender: Any | None = None
) -> int:
    """Deliver every due outbox event once (in-process, like the API relay).
    Emails go to a recording fake unless the test passes its own sender."""
    registry = build_default_registry(
        db, settings=settings, email_sender=email_sender or FakeEmailSender()
    )
    relay = OutboxRelay(db, registry, settings)
    return await relay.run_once()
