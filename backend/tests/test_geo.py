"""Reverse geocoding (Nominatim stubbed), the geocode cache, the device
cookie and the geo rate limit."""

import pytest

from app.repositories.geocode_cache_repository import cache_key
from app.services.geo_service import place_from_nominatim
from tests.helpers import API


async def test_reverse_returns_readable_area_name(client, geocoder) -> None:
    response = await client.get(f"{API}/geo/reverse", params={"lat": 13.0213, "lng": 80.2231})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "lat": 13.0213,
        "lng": 80.2231,
        "areaName": "Saidapet, Chennai",
        "displayName": "Jones Road, Saidapet, Chennai, Tamil Nadu, 600015, India",
    }
    assert geocoder.calls == [(13.0213, 80.2231)]


async def test_reverse_cache_hit_for_nearby_point(client, geocoder, db) -> None:
    first = await client.get(f"{API}/geo/reverse", params={"lat": 13.02131, "lng": 80.22312})
    # Same point once rounded to 4 decimals -> served from geocode_cache.
    second = await client.get(f"{API}/geo/reverse", params={"lat": 13.02129, "lng": 80.22308})
    assert first.status_code == second.status_code == 200
    assert second.json()["areaName"] == "Saidapet, Chennai"
    assert second.json()["lat"] == 13.02129  # the caller's own point is echoed
    assert len(geocoder.calls) == 1
    cached = await db["geocode_cache"].find_one({"_id": "13.0213,80.2231"})
    assert cached["areaName"] == "Saidapet, Chennai"
    assert cached["createdAt"] is not None


async def test_reverse_outage_is_503_and_not_cached(client, geocoder) -> None:
    geocoder.fail = True
    response = await client.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
    assert response.status_code == 503
    assert response.json()["code"] == "GEOCODING_UNAVAILABLE"

    geocoder.fail = False
    response = await client.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
    assert response.status_code == 200
    assert len(geocoder.calls) == 2


async def test_reverse_without_address_uses_coordinates(client, geocoder) -> None:
    geocoder.answer = {"error": "Unable to geocode"}
    response = await client.get(f"{API}/geo/reverse", params={"lat": 10.5, "lng": 81.9})
    assert response.status_code == 200
    assert response.json()["areaName"] == "10.5000, 81.9000"


@pytest.mark.parametrize("params", [{"lat": 91, "lng": 80}, {"lat": 13, "lng": -181}, {"lat": 13}])
async def test_reverse_validates_coordinates(client, params) -> None:
    response = await client.get(f"{API}/geo/reverse", params=params)
    assert response.status_code == 422


@pytest.mark.parametrize(
    ("address", "expected"),
    [
        ({"suburb": "Saidapet", "city": "Chennai"}, "Saidapet, Chennai"),
        ({"neighbourhood": "Kannagi Nagar", "town": "Thoraipakkam"}, "Kannagi Nagar, Thoraipakkam"),
        ({"city_district": "Ambattur", "city": "Chennai"}, "Ambattur, Chennai"),
        ({"village": "Mamallapuram"}, "Mamallapuram"),
        ({"suburb": "Chennai", "city": "Chennai"}, "Chennai"),
        ({"road": "Some Road", "state": "Tamil Nadu"}, None),
    ],
)
def test_area_name_from_address_fields(address, expected) -> None:
    assert place_from_nominatim({"address": address}).area_name == expected


def test_cache_key_rounds_to_four_decimals() -> None:
    assert cache_key(13.02134, 80.22316) == "13.0213,80.2232"
    assert cache_key(-0.00001, 0.0) == "0.0000,0.0000"


# ------------------------------------------------------------------ search --


async def test_search_returns_places_best_first(client, geocoder) -> None:
    response = await client.get(f"{API}/geo/search", params={"q": "Saidapet"})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {
                "lat": 13.0213,
                "lng": 80.2231,
                "areaName": "Saidapet, Chennai",
                "displayName": "Saidapet, Chennai, Tamil Nadu, 600015, India",
                "outsideTamilNadu": False,
            },
            {
                "lat": 17.385,
                "lng": 78.4867,
                "areaName": "Hyderabad",
                "displayName": "Hyderabad, Telangana, India",
                "outsideTamilNadu": True,
            },
        ]
    }
    assert geocoder.search_calls == [("Saidapet", "en", 5)]


async def test_search_cache_ignores_case_and_spacing(client, geocoder) -> None:
    first = await client.get(f"{API}/geo/search", params={"q": "Jones Road  Saidapet"})
    second = await client.get(f"{API}/geo/search", params={"q": "  jones road saidapet "})
    assert first.status_code == second.status_code == 200
    assert second.json() == first.json()
    assert len(geocoder.search_calls) == 1
    assert geocoder.search_calls[0][0] == "Jones Road Saidapet"  # whitespace collapsed


async def test_search_language_is_passed_and_cached_separately(client, geocoder) -> None:
    await client.get(f"{API}/geo/search", params={"q": "Saidapet", "lang": "ta"})
    await client.get(f"{API}/geo/search", params={"q": "Saidapet", "lang": "en"})
    assert [call[1] for call in geocoder.search_calls] == ["ta", "en"]


async def test_search_skips_unusable_and_duplicate_entries(client, geocoder) -> None:
    geocoder.search_answer = [
        {"lat": "not-a-number", "lon": "80.2"},
        {"display_name": "no coordinates"},
        {"lat": "95", "lon": "80"},  # out of range
        {"lat": "13.0827", "lon": "80.2707", "display_name": "Chennai, Tamil Nadu, India"},
        {"lat": "13.08271", "lon": "80.27069", "display_name": "Chennai (duplicate)"},
    ]
    response = await client.get(f"{API}/geo/search", params={"q": "Chennai"})
    items = response.json()["items"]
    assert len(items) == 1
    # No address details: the first part of display_name becomes the area name.
    assert items[0]["areaName"] == "Chennai"


async def test_search_outage_is_503_and_not_cached(client, geocoder) -> None:
    geocoder.fail = True
    response = await client.get(f"{API}/geo/search", params={"q": "Saidapet"})
    assert response.status_code == 503
    assert response.json()["code"] == "GEOCODING_UNAVAILABLE"
    geocoder.fail = False
    response = await client.get(f"{API}/geo/search", params={"q": "Saidapet"})
    assert response.status_code == 200
    assert len(geocoder.search_calls) == 2


@pytest.mark.parametrize("params", [{"q": "ab"}, {}, {"q": "Saidapet", "lang": "fr"}, {"q": "x" * 201}])
async def test_search_validates_input(client, params) -> None:
    response = await client.get(f"{API}/geo/search", params=params)
    assert response.status_code == 422


async def test_search_blank_query_returns_no_items(client, geocoder) -> None:
    response = await client.get(f"{API}/geo/search", params={"q": "     "})
    assert response.status_code == 200
    assert response.json() == {"items": []}
    assert geocoder.search_calls == []


async def test_search_is_rate_limited_with_other_geo_calls(client, settings) -> None:
    settings.rate_limit_geo_per_day = 1
    assert (await client.get(f"{API}/geo/search", params={"q": "Saidapet"})).status_code == 200
    blocked = await client.get(f"{API}/geo/search", params={"q": "Velachery"})
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"


# ------------------------------------------------------------ device + limits --


async def test_device_cookie_is_issued_once(client) -> None:
    first = await client.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
    set_cookie = first.headers.get("set-cookie", "")
    assert "cv_did=" in set_cookie
    assert "httponly" in set_cookie.lower()
    assert "samesite=lax" in set_cookie.lower()
    assert "max-age=31536000" in set_cookie.lower()
    device_id = client.cookies.get("cv_did")
    assert device_id is not None and len(device_id) == 22

    second = await client.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
    assert "cv_did=" not in second.headers.get("set-cookie", "")


async def test_invalid_device_cookie_is_replaced(client) -> None:
    client.cookies.set("cv_did", "not-valid")
    response = await client.get("/health")
    assert "cv_did=" in response.headers.get("set-cookie", "")


async def test_geo_rate_limit_per_device(client, make_client, settings) -> None:
    # A daily window, so the test can't straddle a window boundary.
    settings.rate_limit_geo_per_day = 2
    for _ in range(2):
        ok = await client.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
        assert ok.status_code == 200
    blocked = await client.post(
        f"{API}/geo/parse-maps-link", json={"url": "https://www.google.com/maps?q=13.0,80.2"}
    )
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"
    assert 1 <= int(blocked.headers["retry-after"]) <= 86400

    # Another device is unaffected.
    other = make_client()
    response = await other.get(f"{API}/geo/reverse", params={"lat": 13.0, "lng": 80.2})
    assert response.status_code == 200
