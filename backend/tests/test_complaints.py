"""Complaint additions: coordinates + area name, admin search and sort, the
`/me` status filter, public stats, seed places and indexes."""

import pytest

from app.core.clock import utcnow
from app.domain.enums import Urgency
from app.repositories.complaint_repository import ComplaintRepository
from app.seed import SEED, SEED_PLACES, build_seed_documents
from tests.helpers import ADMIN_EMAIL, API, DESCRIPTION, file_complaint, sign_in

POINT = {"lat": 13.0213, "lng": 80.2231}


async def _seed(db) -> None:
    await ComplaintRepository(db).insert_many(build_seed_documents(utcnow()))


async def _admin(make_client):
    admin = make_client()
    await sign_in(admin, ADMIN_EMAIL)
    return admin


# ------------------------------------------------------------- coordinates --


async def test_create_with_coordinates_sets_area_name(client, ai, geocoder, db) -> None:
    await sign_in(client, "citizen@example.com")
    complaint = await file_complaint(client, coordinates=POINT, locationSource="gps")
    assert complaint["coordinates"] == POINT
    assert complaint["locationSource"] == "gps"
    assert "areaName" not in complaint  # internal; only the share view shows it
    assert isinstance(complaint["triage"]["latencyMs"], int)

    stored = await db["complaints"].find_one({"ticketId": complaint["ticketId"]})
    assert stored["areaName"] == "Saidapet, Chennai"
    assert stored["coordinates"] == POINT

    # A second complaint at the same spot is answered from the geocode cache.
    await file_complaint(client, coordinates=POINT, locationSource="map")
    assert len(geocoder.calls) == 1


async def test_create_survives_a_geocoder_outage(client, ai, geocoder, db) -> None:
    geocoder.fail = True
    await sign_in(client, "citizen@example.com")
    complaint = await file_complaint(client, coordinates=POINT, locationSource="map")
    stored = await db["complaints"].find_one({"ticketId": complaint["ticketId"]})
    assert stored["areaName"] is None


async def test_create_without_coordinates(client, ai, geocoder) -> None:
    await sign_in(client, "citizen@example.com")
    complaint = await file_complaint(client)
    assert complaint["coordinates"] is None
    assert complaint["locationSource"] is None
    assert geocoder.calls == []


@pytest.mark.parametrize(
    "extra",
    [
        {"coordinates": {"lat": 91, "lng": 80}},
        {"coordinates": {"lat": 13, "lng": 181}},
        {"coordinates": {"lat": 13}},
        {"locationSource": "carrier_pigeon"},
    ],
)
async def test_create_validates_location_fields(client, ai, extra) -> None:
    await sign_in(client, "citizen@example.com")
    response = await client.post(
        f"{API}/complaints", json={"description": DESCRIPTION, "location": "Saidapet", **extra}
    )
    assert response.status_code == 422


async def test_old_documents_read_with_null_location_fields(make_client, db) -> None:
    await db["complaints"].insert_one(
        {
            "ticketId": "CV-0999",
            "description": "Legacy complaint written before coordinates existed.",
            "location": "Somewhere",
            "category": "General",
            "department": "General Administration",
            "urgency": "Low",
            "aiSummary": "Legacy",
            "status": "New",
            "statusHistory": [{"status": "New", "at": utcnow()}],
            "createdAt": utcnow(),
            "updatedAt": utcnow(),
            "version": 1,
        }
    )
    admin = await _admin(make_client)
    response = await admin.get(f"{API}/complaints/CV-0999")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["coordinates"] is None
    assert body["locationSource"] is None


# ------------------------------------------------------------ search + sort --


async def _ids(admin, **params) -> list[str]:
    response = await admin.get(f"{API}/complaints", params={"limit": 100, **params})
    assert response.status_code == 200, response.text
    return [item["ticketId"] for item in response.json()["items"]]


async def test_search_by_ticket_id(make_client, db) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    assert await _ids(admin, q="CV-1007") == ["CV-1007"]
    assert await _ids(admin, q="cv-1007") == ["CV-1007"]  # case-insensitive
    assert sorted(await _ids(admin, q="cv-100")) == [f"CV-100{i}" for i in range(1, 10)]
    assert await _ids(admin, q="1012") == ["CV-1012"]  # bare number = ticket number


async def test_search_summary_and_location_text(make_client, db) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    assert await _ids(admin, q="PULIANTHOPE") == ["CV-1010"]  # location + summary
    assert await _ids(admin, q="dengue") == ["CV-1009"]  # summary only
    assert await _ids(admin, q="elliot") == ["CV-1015"]  # location only
    response = await admin.get(f"{API}/complaints", params={"q": "velachery"})
    assert response.json()["total"] == 1


@pytest.mark.parametrize("q", [".*", "(", "a[", "\\", "$where"])
async def test_search_escapes_regex(make_client, db, q) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    assert await _ids(admin, q=q) == []


async def test_search_combines_with_filters_and_blank_q_is_ignored(make_client, db) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    assert await _ids(admin, q="Chennai", urgency="Critical") == await _ids(
        admin, q="chennai", urgency="Critical"
    )
    assert len(await _ids(admin, q="   ")) == 15


async def test_sort_orders(make_client, db) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    newest = await _ids(admin)
    assert newest == await _ids(admin, sort="newest")
    assert await _ids(admin, sort="oldest") == list(reversed(newest))

    response = await admin.get(f"{API}/complaints", params={"sort": "urgency", "limit": 100})
    items = response.json()["items"]
    rank = {"Critical": 0, "High": 1, "Low": 2}
    keys = [(rank[i["urgency"]], i["createdAt"]) for i in items]
    # Critical > High > Low, and newest first inside each urgency.
    assert [k[0] for k in keys] == sorted(k[0] for k in keys)
    for (r1, c1), (r2, c2) in zip(keys, keys[1:], strict=False):
        if r1 == r2:
            assert c1 >= c2
    assert response.json()["total"] == 15
    assert all("_urgencyRank" not in item for item in items)


async def test_urgency_sort_paginates(make_client, db) -> None:
    await _seed(db)
    admin = await _admin(make_client)
    full = await _ids(admin, sort="urgency")
    page = await _ids(admin, sort="urgency", limit=4, offset=4)
    assert page == full[4:8]


async def test_invalid_sort_is_422(make_client) -> None:
    admin = await _admin(make_client)
    response = await admin.get(f"{API}/complaints", params={"sort": "random"})
    assert response.status_code == 422


# --------------------------------------------------------- /me status filter --


async def test_me_status_filter(make_client, ai) -> None:
    citizen = make_client()
    await sign_in(citizen, "citizen@example.com")
    admin = await _admin(make_client)
    first = await file_complaint(citizen)
    second = await file_complaint(citizen, "Garbage not collected near the market for a week.")
    third = await file_complaint(citizen, "Water pipe leaking on the main road since Monday.")
    await admin.patch(f"{API}/complaints/{second['ticketId']}", json={"status": "In Progress"})
    await admin.patch(f"{API}/complaints/{third['ticketId']}", json={"status": "Resolved"})

    async def mine(**params) -> list[str]:
        response = await citizen.get(f"{API}/me/complaints", params=params)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["total"] == len(body["items"])
        return [item["ticketId"] for item in body["items"]]

    assert await mine(status="New") == [first["ticketId"]]
    assert await mine(status="In Progress") == [second["ticketId"]]
    assert await mine(status="Resolved") == [third["ticketId"]]
    assert sorted(await mine(status="Open")) == sorted([first["ticketId"], second["ticketId"]])
    assert len(await mine()) == 3

    response = await citizen.get(f"{API}/me/complaints", params={"status": "Closed"})
    assert response.status_code == 422


# ------------------------------------------------------------- public stats --


async def test_public_stats(client, db) -> None:
    await _seed(db)
    response = await client.get(f"{API}/stats/public")
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"total", "resolvedPercent", "avgTriageSeconds"}
    resolved = sum(1 for d in build_seed_documents(utcnow()) if d.status == "Resolved")
    assert body["total"] == 15
    assert body["resolvedPercent"] == round(resolved * 100 / 15, 1)
    expected_avg = sum(p.triage_latency_ms for p in SEED_PLACES) / len(SEED_PLACES) / 1000
    assert body["avgTriageSeconds"] == round(expected_avg, 2)


async def test_public_stats_empty_and_cached(client, db) -> None:
    empty = (await client.get(f"{API}/stats/public")).json()
    assert empty == {"total": 0, "resolvedPercent": 0.0, "avgTriageSeconds": None}

    await _seed(db)
    # Cached for 60 s: still the earlier answer.
    assert (await client.get(f"{API}/stats/public")).json() == empty


async def test_openapi_lists_the_new_endpoints(client) -> None:
    response = await client.get("/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    for path in (
        "/api/v1/triage/preview",
        "/api/v1/geo/reverse",
        "/api/v1/geo/parse-maps-link",
        "/api/v1/notifications",
        "/api/v1/notifications/unread-count",
        "/api/v1/notifications/{notification_id}/read",
        "/api/v1/notifications/read-all",
        "/api/v1/complaints/{ticket_id}/share",
        "/api/v1/share/{token}",
        "/api/v1/stats/public",
    ):
        assert path in paths


# -------------------------------------------------------------- seed + indexes --


def test_seed_complaints_have_real_places() -> None:
    documents = build_seed_documents(utcnow())
    assert len(documents) == len(SEED) == 15
    for document in documents:
        assert document.coordinates is not None
        assert 12.5 < document.coordinates.lat < 13.3
        assert 79.5 < document.coordinates.lng < 80.4
        assert document.location_source == "map"
        assert document.area_name
        assert document.triage.latency_ms
    assert any(d.urgency == Urgency.CRITICAL for d in documents)


async def test_indexes_for_new_collections(db) -> None:
    notifications = await db["notifications"].index_information()
    assert notifications["uniq_eventId_userId"]["unique"] is True
    assert notifications["ttl_createdAt"]["expireAfterSeconds"] == 90 * 86400
    previews = await db["triage_previews"].index_information()
    assert previews["uniq_previewId"]["unique"] is True
    assert previews["ttl_createdAt"]["expireAfterSeconds"] == 15 * 60
    geocode = await db["geocode_cache"].index_information()
    assert geocode["ttl_createdAt"]["expireAfterSeconds"] == 30 * 86400
    rate_limits = await db["rate_limits"].index_information()
    assert rate_limits["ttl_expiresAt"]["expireAfterSeconds"] == 0
    share_links = await db["share_links"].index_information()
    assert share_links["uniq_token"]["unique"] is True
