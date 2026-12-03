"""Complaint photos: validation, metadata stripping, storage, attach-once.

No network: the image store is a fake (see `FakeImageStore`)."""

import io
import os
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from PIL import Image

from app.api.deps import get_image_store
from app.core.config import Settings
from app.services.media_service import prepare_photo
from tests.helpers import API, DESCRIPTION, FakeImageStore, make_jpeg, sign_in

GPS_IFD = 0x8825


def _upload(client: httpx.AsyncClient, data: bytes, name: str = "photo.jpg") -> Any:
    return client.post(
        f"{API}/media/complaint-photo",
        files={"file": (name, data, "image/jpeg")},
    )


def _complaint_body(**extra: Any) -> dict[str, Any]:
    return {"description": DESCRIPTION, "location": "Jones Road, Saidapet", **extra}


async def _signed_in(make_client, email: str) -> httpx.AsyncClient:
    client = make_client()
    await sign_in(client, email)
    return client


# ---- upload: happy path and privacy --------------------------------------------


async def test_upload_strips_gps_exif_and_stores_a_jpeg(make_client, image_store) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    source = make_jpeg((320, 200), gps=True)
    assert Image.open(io.BytesIO(source)).getexif().get_ifd(GPS_IFD)  # the input has GPS

    response = await _upload(client, source)

    assert response.status_code == 201, response.text
    body = response.json()
    assert set(body) == {"publicId", "url", "width", "height"}
    assert (body["width"], body["height"]) == (320, 200)
    assert body["url"].startswith("https://")
    stored, folder = image_store.uploads[0]
    assert folder.startswith("cityvoice/")  # <CLOUDINARY_FOLDER>/<ownerId>
    assert stored.startswith(b"\xff\xd8\xff")
    assert b"Exif" not in stored
    assert not Image.open(io.BytesIO(stored)).getexif()


async def test_upload_requires_sign_in(client, image_store) -> None:
    response = await _upload(client, make_jpeg())
    assert response.status_code == 401
    assert response.json()["code"] == "NOT_AUTHENTICATED"
    assert image_store.uploads == []


async def test_long_side_is_capped_at_2048(make_client, image_store) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    response = await _upload(client, make_jpeg((3000, 1000)))
    assert response.status_code == 201, response.text
    assert (response.json()["width"], response.json()["height"]) == (2048, 683)


async def test_png_with_transparency_is_flattened_onto_white() -> None:
    image = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    out = io.BytesIO()
    image.save(out, format="PNG")

    prepared = prepare_photo(out.getvalue())

    result = Image.open(io.BytesIO(prepared.data))
    assert result.format == "JPEG"
    assert result.getpixel((0, 0)) == (255, 255, 255)


# ---- validation order: size, magic bytes, then Pillow ---------------------------


async def test_wrong_magic_bytes_are_415_whatever_the_name(make_client, image_store) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    gif = b"GIF89a" + b"\x00" * 64

    response = await _upload(client, gif, name="photo.jpg")

    assert response.status_code == 415
    assert response.json()["code"] == "PHOTO_UNSUPPORTED_TYPE"
    assert image_store.uploads == []


async def test_plain_text_renamed_to_jpg_is_415(make_client) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    response = await _upload(client, b"just some text, not a picture " * 10, name="photo.jpg")
    assert response.status_code == 415


async def test_corrupt_image_with_valid_magic_is_422(make_client, image_store) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    corrupt = b"\xff\xd8\xff\xe0" + b"not really a jpeg" * 50

    response = await _upload(client, corrupt)

    assert response.status_code == 422
    assert response.json()["code"] == "PHOTO_INVALID"
    assert image_store.uploads == []


async def test_truncated_jpeg_is_422(make_client) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    full = make_jpeg((400, 400))
    response = await _upload(client, full[: len(full) // 3])
    assert response.status_code == 422
    assert response.json()["code"] == "PHOTO_INVALID"


async def test_declared_oversized_body_is_413_before_it_is_read(
    make_client, settings: Settings, image_store
) -> None:
    settings.upload_max_bytes = 2048
    client = await _signed_in(make_client, "citizen@example.com")
    too_big = os.urandom(200_000)  # declared length far past 2 KB + the framing allowance

    response = await _upload(client, too_big)

    assert response.status_code == 413
    assert response.json()["code"] == "PHOTO_TOO_LARGE"
    assert image_store.uploads == []


async def test_streamed_oversized_body_is_413(make_client, settings: Settings, image_store) -> None:
    """No Content-Length (chunked): the body is cut off as it streams in."""
    settings.upload_max_bytes = 1024
    client = await _signed_in(make_client, "citizen@example.com")
    boundary = "xBOUNDARYx"
    head = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"p.jpg\"\r\n"
        "Content-Type: image/jpeg\r\n\r\n"
    ).encode()
    filler = b"\xff\xd8\xff" + b"0" * 4096
    tail = f"\r\n--{boundary}--\r\n".encode()

    async def chunks() -> AsyncIterator[bytes]:
        yield head
        for _ in range(200):  # ~800 KB, far past the 64 KB + 1 KB limit
            yield filler

        yield tail

    response = await client.post(
        f"{API}/media/complaint-photo",
        content=chunks(),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )

    assert response.status_code == 413
    assert response.json()["code"] == "PHOTO_TOO_LARGE"
    assert image_store.uploads == []


async def test_missing_file_field_is_422(make_client) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    response = await client.post(
        f"{API}/media/complaint-photo",
        files={"other": ("photo.jpg", make_jpeg(), "image/jpeg")},
    )
    assert response.status_code == 422
    assert response.json()["code"] == "PHOTO_INVALID"


async def test_upload_is_rate_limited_per_user(make_client, settings: Settings) -> None:
    settings.rate_limit_upload_per_day = 2
    client = await _signed_in(make_client, "citizen@example.com")
    assert (await _upload(client, make_jpeg())).status_code == 201
    assert (await _upload(client, make_jpeg())).status_code == 201

    third = await _upload(client, make_jpeg())

    assert third.status_code == 429
    assert third.json()["code"] == "RATE_LIMITED"
    assert int(third.headers["Retry-After"]) >= 1


async def test_missing_cloudinary_settings_is_503(make_client, app) -> None:
    app.dependency_overrides.pop(get_image_store)  # the real store, with no credentials
    client = await _signed_in(make_client, "citizen@example.com")

    response = await _upload(client, make_jpeg())

    assert response.status_code == 503
    assert response.json()["code"] == "MEDIA_NOT_CONFIGURED"


async def test_storage_failure_is_502_and_records_nothing(
    make_client, image_store: FakeImageStore, db
) -> None:
    image_store.fail = True
    client = await _signed_in(make_client, "citizen@example.com")

    response = await _upload(client, make_jpeg())

    assert response.status_code == 502
    assert response.json()["code"] == "PHOTO_UPLOAD_FAILED"
    assert await db["media_uploads"].count_documents({}) == 0


# ---- attach ------------------------------------------------------------------


async def test_photo_attaches_once_and_is_returned_to_the_owner(make_client, db) -> None:
    owner = await _signed_in(make_client, "citizen@example.com")
    upload = (await _upload(owner, make_jpeg((320, 240)))).json()

    created = await owner.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId=upload["publicId"])
    )

    assert created.status_code == 201, created.text
    photo = created.json()["photo"]
    assert photo == {
        "url": upload["url"],
        "publicId": upload["publicId"],
        "width": 320,
        "height": 240,
    }
    fetched = await owner.get(f"{API}/complaints/{created.json()['ticketId']}")
    assert fetched.json()["photo"] == photo

    record = await db["media_uploads"].find_one({"_id": upload["publicId"]})
    assert record is not None and record["usedBy"] == created.json()["ticketId"]
    assert "expireAt" not in record  # a used photo never expires

    again = await owner.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId=upload["publicId"])
    )
    assert again.status_code == 422
    assert again.json()["code"] == "PHOTO_NOT_FOUND"
    assert await db["complaints"].count_documents({}) == 1  # nothing written


async def test_someone_elses_photo_cannot_be_attached(make_client, db) -> None:
    alice = await _signed_in(make_client, "alice@example.com")
    bob = await _signed_in(make_client, "bob@example.com")
    upload = (await _upload(alice, make_jpeg())).json()

    response = await bob.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId=upload["publicId"])
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PHOTO_NOT_FOUND"
    assert await db["complaints"].count_documents({}) == 0
    record = await db["media_uploads"].find_one({"_id": upload["publicId"]})
    assert record is not None and record["usedBy"] is None  # still free for Alice


async def test_unknown_photo_id_is_422(make_client) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    response = await client.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId="cityvoice/nope/none")
    )
    assert response.status_code == 422
    assert response.json()["code"] == "PHOTO_NOT_FOUND"


async def test_malformed_photo_id_is_a_validation_error(make_client) -> None:
    client = await _signed_in(make_client, "citizen@example.com")
    response = await client.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId="bad id with spaces!")
    )
    assert response.status_code == 422


async def test_public_share_view_never_contains_the_photo(make_client) -> None:
    owner = await _signed_in(make_client, "citizen@example.com")
    upload = (await _upload(owner, make_jpeg())).json()
    created = await owner.post(
        f"{API}/complaints", json=_complaint_body(photoPublicId=upload["publicId"])
    )
    ticket = created.json()["ticketId"]
    token = (await owner.post(f"{API}/complaints/{ticket}/share")).json()["token"]

    shared = await make_client().get(f"{API}/share/{token}")

    assert shared.status_code == 200
    assert "photo" not in shared.json()
    assert upload["url"] not in shared.text
    assert upload["publicId"] not in shared.text


async def test_complaints_without_a_photo_read_photo_as_null(make_client) -> None:
    owner = await _signed_in(make_client, "citizen@example.com")
    created = await owner.post(f"{API}/complaints", json=_complaint_body())
    assert created.status_code == 201
    assert created.json()["photo"] is None


async def test_upload_expiry_index_exists(db) -> None:
    from app.core.database import MEDIA_UPLOADS

    info = await db[MEDIA_UPLOADS].index_information()
    assert info["ttl_expireAt"]["expireAfterSeconds"] == 0


@pytest.fixture(autouse=True)
def _no_real_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Belt and braces: even if a test forgets the fake, nothing reaches Cloudinary."""
    import cloudinary.uploader

    def _refuse(*args: object, **kwargs: object) -> None:
        raise RuntimeError("real Cloudinary upload attempted in tests")

    monkeypatch.setattr(cloudinary.uploader, "upload", _refuse)
