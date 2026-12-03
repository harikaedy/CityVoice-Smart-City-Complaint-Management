"""AI triage preview: create, reuse by description hash, reuse on submit by
previewId (and the hash-mismatch path), and the rate limiter."""

from datetime import UTC, datetime, timedelta

import pytest

from app.core.errors import RateLimitedError
from app.repositories.rate_limit_repository import RateLimitRepository
from app.schemas.triage import description_hash
from app.services.rate_limiter import RateBucket, RateLimiter, RatePolicy, WindowLimit
from tests.helpers import API, DESCRIPTION, file_complaint, sign_in

OTHER_DESCRIPTION = "Streetlights on the main road have been off for a whole week now."


async def _preview(client, description: str = DESCRIPTION):
    return await client.post(f"{API}/triage/preview", json={"description": description})


async def test_preview_create(client, ai, db) -> None:
    response = await _preview(client)
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "previewId",
        "category",
        "department",
        "urgency",
        "summary",
        "provider",
        "source",
    }
    assert body["category"] == "Drainage & Sewage"
    assert body["urgency"] == "Critical"
    assert body["provider"] == "test"
    assert body["source"] == "ai"
    assert ai.calls == 1

    stored = await db["triage_previews"].find_one({"previewId": body["previewId"]})
    assert stored["descriptionHash"] == description_hash(DESCRIPTION)
    assert stored["triage"]["category"] == "Drainage & Sewage"
    assert stored["createdAt"] is not None


async def test_same_description_reuses_preview_without_ai_or_limit(client, ai, settings) -> None:
    settings.rate_limit_preview_per_day = 1
    first = (await _preview(client)).json()
    for text in (DESCRIPTION, f"  {DESCRIPTION}\n", DESCRIPTION):
        again = await _preview(client, text)
        assert again.status_code == 200, again.text
        assert again.json() == first
    assert ai.calls == 1

    # The cache hits didn't count: the single allowed AI call was the first one.
    blocked = await _preview(client, OTHER_DESCRIPTION)
    assert blocked.status_code == 429


async def test_preview_rate_limited_after_limit(client, ai, settings) -> None:
    settings.rate_limit_preview_per_day = 2
    for i in range(2):
        assert (await _preview(client, f"{OTHER_DESCRIPTION} #{i}")).status_code == 200
    blocked = await _preview(client, f"{OTHER_DESCRIPTION} #3")
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"
    assert int(blocked.headers["retry-after"]) >= 1
    assert ai.calls == 2


async def test_preview_limit_counts_the_signed_in_user_across_devices(
    make_client, ai, settings
) -> None:
    settings.rate_limit_preview_per_day = 1
    phone, laptop = make_client(), make_client()
    await sign_in(phone, "asha@example.com")
    await sign_in(laptop, "asha@example.com")
    assert (await _preview(phone, f"{OTHER_DESCRIPTION} a")).status_code == 200
    # New device, same user -> the per-user counter is already at the limit.
    assert (await _preview(laptop, f"{OTHER_DESCRIPTION} b")).status_code == 429


async def test_global_ceiling_and_blocked_requests_do_not_drain_it(
    make_client, ai, settings
) -> None:
    settings.rate_limit_preview_per_day = 1
    settings.rate_limit_preview_global_per_day = 2
    a, b, c = make_client(), make_client(), make_client()
    assert (await _preview(a, f"{OTHER_DESCRIPTION} 1")).status_code == 200
    # Refused by a's own limit: rolled back, so the global count stays at 1.
    assert (await _preview(a, f"{OTHER_DESCRIPTION} 2")).status_code == 429
    assert (await _preview(b, f"{OTHER_DESCRIPTION} 3")).status_code == 200
    # Global ceiling (2) reached, although c never asked before.
    assert (await _preview(c, f"{OTHER_DESCRIPTION} 4")).status_code == 429
    assert ai.calls == 2


@pytest.mark.parametrize("text", ["too short", " " * 30, "x" * 2001])
async def test_preview_validation(client, ai, text) -> None:
    response = await _preview(client, text)
    assert response.status_code == 422
    assert ai.calls == 0


async def test_fallback_preview_is_not_reused(client, ai) -> None:
    ai.answer = None
    first = (await _preview(client)).json()
    assert first["source"] == "fallback"
    assert first["provider"] is None

    ai.answer = {"category": "Water Supply", "urgency": "High", "summary": "No water"}
    second = (await _preview(client)).json()
    assert second["source"] == "ai"
    assert second["previewId"] != first["previewId"]


# ------------------------------------------------------- reuse on submit --


async def test_submit_reuses_preview_when_description_matches(client, ai) -> None:
    await sign_in(client, "citizen@example.com")
    preview = (await _preview(client)).json()
    assert ai.calls == 1

    complaint = await file_complaint(client, f" {DESCRIPTION} ", previewId=preview["previewId"])
    assert ai.calls == 1  # no second AI call
    assert complaint["category"] == preview["category"]
    assert complaint["urgency"] == preview["urgency"]
    assert complaint["aiSummary"] == preview["summary"]
    assert complaint["triage"]["source"] == "ai"
    assert complaint["triage"]["provider"] == "test"
    assert complaint["triage"]["latencyMs"] >= 0


async def test_submit_with_mismatched_description_triages_again(client, ai) -> None:
    await sign_in(client, "citizen@example.com")
    preview = (await _preview(client)).json()

    ai.answer = {"category": "Street Lighting", "urgency": "High", "summary": "Lights out"}
    complaint = await file_complaint(client, OTHER_DESCRIPTION, previewId=preview["previewId"])
    assert ai.calls == 2
    assert complaint["category"] == "Street Lighting"


async def test_submit_with_unknown_or_expired_preview_triages_again(client, ai, db) -> None:
    await sign_in(client, "citizen@example.com")
    await file_complaint(client, previewId="unknown-preview-id")
    assert ai.calls == 1

    stale = datetime.now(UTC) - timedelta(minutes=20)
    await db["triage_previews"].insert_one(
        {
            "previewId": "expired-preview-1",
            "descriptionHash": description_hash(DESCRIPTION),
            "triage": {
                "category": "Water Supply",
                "department": "Water Board",
                "urgency": "Low",
                "summary": "stale",
                "source": "ai",
                "provider": "test",
                "latencyMs": 900,
            },
            "createdAt": stale,
        }
    )
    complaint = await file_complaint(client, previewId="expired-preview-1")
    assert ai.calls == 2
    assert complaint["category"] == "Drainage & Sewage"


async def test_submit_rejects_malformed_preview_id(client, ai) -> None:
    await sign_in(client, "citizen@example.com")
    response = await client.post(
        f"{API}/complaints",
        json={"description": DESCRIPTION, "location": "Saidapet", "previewId": "bad id!"},
    )
    assert response.status_code == 422


# ------------------------------------------------------------ the limiter --


async def test_rate_limiter_windows_and_retry_after(db) -> None:
    # In the future: mongomock applies the TTL index against the real clock.
    now = datetime(2099, 12, 3, 10, 0, 50, tzinfo=UTC)
    limiter = RateLimiter(
        RateLimitRepository(db),
        {RateBucket.PREVIEW: RatePolicy(per_client=(WindowLimit(2, 60),))},
        clock=lambda: now,
    )
    await limiter.hit(RateBucket.PREVIEW, device_id="device-a")
    await limiter.hit(RateBucket.PREVIEW, device_id="device-a")
    with pytest.raises(RateLimitedError) as caught:
        await limiter.hit(RateBucket.PREVIEW, device_id="device-a")
    assert caught.value.retry_after_seconds == 10  # the minute ends at 10:01:00
    assert caught.value.headers == {"Retry-After": "10"}

    counter = await db["rate_limits"].find_one({"_id": {"$regex": "^preview:device:device-a:60:"}})
    assert counter["count"] == 2  # the refused hit was rolled back
    assert counter["expiresAt"] == datetime(2099, 12, 3, 10, 1, 0, tzinfo=UTC)

    # Next window: allowed again.
    now = datetime(2099, 12, 3, 10, 1, 1, tzinfo=UTC)
    await limiter.hit(RateBucket.PREVIEW, device_id="device-a")


async def test_rate_limiter_can_be_disabled(db) -> None:
    limiter = RateLimiter(
        RateLimitRepository(db),
        {RateBucket.GEO: RatePolicy(per_client=(WindowLimit(1, 60),))},
        enabled=False,
    )
    for _ in range(3):
        await limiter.hit(RateBucket.GEO, device_id="d")
    assert await db["rate_limits"].count_documents({}) == 0
