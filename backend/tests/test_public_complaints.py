"""Public complaints list: no sign-in, safe fields only, filters, sort, near-me."""

from datetime import UTC, datetime

from app.domain.public_listing import haversine_km
from tests.helpers import API

CENTRE = (13.0827, 80.2707)  # Chennai city centre
# Latitude offsets: 0.0045 deg ~ 0.5 km, 0.027 ~ 3 km, 0.072 ~ 8 km.
NEAR_HALF_KM = (CENTRE[0] + 0.0045, CENTRE[1])
THREE_KM = (CENTRE[0] + 0.027, CENTRE[1])
EIGHT_KM = (CENTRE[0] + 0.072, CENTRE[1])


def _doc(
    ticket: str,
    *,
    created: datetime,
    urgency: str = "Low",
    status: str = "New",
    category: str = "Water Supply",
    department: str = "Water Board",
    area: str | None = "Saidapet",
    point: tuple[float, float] | None = None,
) -> dict:
    return {
        "ticketId": ticket,
        "description": f"secret description for {ticket}",
        "location": f"{area or 'Somewhere'} main road",
        "photo": {"url": "https://img.test/x.jpg", "publicId": "p/1", "width": 10, "height": 10},
        "photoUrl": "https://img.test/x.jpg",
        "category": category,
        "department": department,
        "urgency": urgency,
        "aiSummary": f"summary {ticket}",
        "status": status,
        "statusHistory": [{"status": status, "at": created}],
        "createdAt": created,
        "updatedAt": created,
        "version": 1,
        "ownerId": "owner-1",
        "ownerEmail": "private@example.com",
        "areaName": area,
        "coordinates": {"lat": point[0], "lng": point[1]} if point else None,
        "locationSource": "gps" if point else None,
        "triage": {"source": "ai", "pending": False, "attempts": 0, "updatedAt": created},
    }


async def _seed(db) -> None:
    day = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
    await db["complaints"].insert_many(
        [
            _doc("CV-1001", created=day, urgency="Low", status="Resolved", area="Saidapet", point=CENTRE),
            _doc("CV-1002", created=day.replace(day=2), urgency="Critical", status="New", area="Velachery", point=NEAR_HALF_KM),
            _doc("CV-1003", created=day.replace(day=3), urgency="High", status="In Progress", category="Roads & Potholes", department="Roads & Highways Department", area="Saidapet", point=THREE_KM),
            _doc("CV-1004", created=day.replace(day=4), urgency="Low", status="In Progress", category="Electricity", department="Electricity Board", area="T. Nagar", point=EIGHT_KM),
            _doc("CV-1005", created=day.replace(day=5), urgency="Critical", status="Resolved", area=None),  # no point
        ]
    )


async def _list(client, **params) -> dict:
    response = await client.get(f"{API}/public/complaints", params={"limit": 100, **params})
    assert response.status_code == 200, response.text
    return response.json()


async def _ids(client, **params) -> list[str]:
    return [item["ticketId"] for item in (await _list(client, **params))["items"]]


# ------------------------------------------------------------- privacy --


async def test_public_list_needs_no_sign_in_and_sends_safe_fields_only(client, db) -> None:
    await _seed(db)
    body = await _list(client)
    assert body["total"] == 5
    item = next(i for i in body["items"] if i["ticketId"] == "CV-1001")
    assert set(item) == {
        "ticketId", "category", "department", "urgency", "status",
        "areaName", "createdAt", "approxLocation", "distanceKm",
    }
    assert item["approxLocation"] is True
    assert item["distanceKm"] is None  # not near-me mode
    no_point = next(i for i in body["items"] if i["ticketId"] == "CV-1005")
    assert no_point["approxLocation"] is False
    # Nothing private or exact leaks into the response body.
    text = str(body)
    for leaked in ("secret description", "ownerId", "private@example.com", "photo", "13.08", "coordinates"):
        assert leaked not in text


# ------------------------------------------------------------- filters --


async def test_status_urgency_category_department_filters(client, db) -> None:
    await _seed(db)
    assert await _ids(client, status="Resolved", sort="oldest") == ["CV-1001", "CV-1005"]
    assert await _ids(client, urgency="Critical") == ["CV-1005", "CV-1002"]
    assert await _ids(client, category="Electricity") == ["CV-1004"]
    assert await _ids(client, department="Roads & Highways Department") == ["CV-1003"]


async def test_area_is_a_case_insensitive_text_match(client, db) -> None:
    await _seed(db)
    assert await _ids(client, area="SAIDAPET") == ["CV-1003", "CV-1001"]
    assert await _ids(client, area="nagar") == ["CV-1004"]
    # Regex characters are literal, never a pattern.
    assert await _ids(client, area=".*") == []


async def test_date_range_is_inclusive_in_india_time(client, db) -> None:
    day = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)  # 2 Dec 20:00 UTC = 3 Dec 01:30 IST
    await db["complaints"].insert_one(_doc("CV-2001", created=day, area="Adyar"))
    # Counted on 3 Dec in India time, even though the UTC date is still 2 Dec.
    assert await _ids(client, **{"from": "2026-12-03", "to": "2026-12-03"}) == ["CV-2001"]
    assert await _ids(client, **{"to": "2026-12-02"}) == []


async def test_invalid_filters_are_422(client) -> None:
    cases = [
        {"department": "Nope"},
        {"category": "Nope"},
        {"from": "2026-12-05", "to": "2026-12-01"},
        {"lat": 13.0},  # lat without lng
        {"sort": "distance"},  # distance needs a point
        {"lat": 13.0, "lng": 80.2, "radiusKm": 3},
        {"area": "x" * 101},
    ]
    for params in cases:
        response = await client.get(f"{API}/public/complaints", params=params)
        assert response.status_code == 422, params


# ------------------------------------------------------------ sort --


async def test_sort_orders_and_pagination(client, db) -> None:
    await _seed(db)
    newest = await _ids(client)
    assert newest == ["CV-1005", "CV-1004", "CV-1003", "CV-1002", "CV-1001"]
    assert await _ids(client, sort="oldest") == list(reversed(newest))
    # Critical first, then newest first inside the same urgency.
    assert await _ids(client, sort="urgency") == ["CV-1005", "CV-1002", "CV-1003", "CV-1004", "CV-1001"]
    # New, then In Progress, then Resolved; newest first inside each.
    assert await _ids(client, sort="status") == ["CV-1002", "CV-1004", "CV-1003", "CV-1005", "CV-1001"]
    assert await _ids(client, sort="urgency", limit=2, offset=2) == ["CV-1003", "CV-1004"]


# ------------------------------------------------------------ near-me --


async def test_near_me_keeps_only_points_within_the_radius(client, db) -> None:
    await _seed(db)
    lat, lng = CENTRE
    near_1 = await _list(client, lat=lat, lng=lng, radiusKm=1)
    assert sorted(i["ticketId"] for i in near_1["items"]) == ["CV-1001", "CV-1002"]
    near_5 = await _list(client, lat=lat, lng=lng, radiusKm=5)
    assert sorted(i["ticketId"] for i in near_5["items"]) == ["CV-1001", "CV-1002", "CV-1003"]
    near_10 = await _list(client, lat=lat, lng=lng, radiusKm=10)
    assert near_10["total"] == 4  # CV-1005 has no point, so it never matches
    assert "CV-1005" not in [i["ticketId"] for i in near_10["items"]]


async def test_near_me_distance_is_exact_and_sorts_nearest_first(client, db) -> None:
    await _seed(db)
    lat, lng = CENTRE
    body = await _list(client, lat=lat, lng=lng, radiusKm=10, sort="distance")
    ids = [i["ticketId"] for i in body["items"]]
    assert ids == ["CV-1001", "CV-1002", "CV-1003", "CV-1004"]
    distances = [i["distanceKm"] for i in body["items"]]
    assert distances == sorted(distances)
    expected = haversine_km(lat, lng, *NEAR_HALF_KM)
    assert abs(distances[1] - round(expected, 3)) < 1e-6
    assert 0.4 < distances[1] < 0.6  # about half a kilometre


async def test_near_me_default_sort_is_newest_and_paginates(client, db) -> None:
    await _seed(db)
    lat, lng = CENTRE
    full = await _ids(client, lat=lat, lng=lng, radiusKm=10)
    assert full == ["CV-1004", "CV-1003", "CV-1002", "CV-1001"]
    assert await _ids(client, lat=lat, lng=lng, radiusKm=10, limit=2, offset=2) == ["CV-1002", "CV-1001"]


async def test_near_me_combines_with_filters(client, db) -> None:
    await _seed(db)
    lat, lng = CENTRE
    ids = await _ids(client, lat=lat, lng=lng, radiusKm=10, status="In Progress")
    assert ids == ["CV-1004", "CV-1003"]


async def test_openapi_lists_the_public_route(client) -> None:
    schema = (await client.get("/openapi.json")).json()
    assert f"{API}/public/complaints" in schema["paths"]
