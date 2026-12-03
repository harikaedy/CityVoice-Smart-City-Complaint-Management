"""Google Maps link parsing: every supported format, the short-link redirect
allowlist, and invalid links. No network: redirects come from a fake."""

import asyncio

import pytest

from app.core.errors import InvalidMapsLinkError
from app.services.maps_link import (
    MapsLinkResolver,
    extract_coordinates,
    is_google_host,
    is_outside_tamil_nadu,
)
from tests.helpers import API, FakeRedirects

PLACE = (13.0213, 80.2231)


@pytest.mark.parametrize(
    "url",
    [
        "https://www.google.com/maps/@13.0213,80.2231,17z",
        "https://www.google.com/maps/place/Saidapet/@13.0301,80.2101,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d13.0213!4d80.2231!16s",
        "https://www.google.com/maps?q=13.0213,80.2231",
        "https://maps.google.com/?q=loc:13.0213,80.2231",
        "https://www.google.com/maps/search/?api=1&query=13.0213%2C80.2231",
        "https://maps.google.co.in/maps?ll=13.0213,80.2231&z=16",
        "https://maps.google.com/maps?saddr=Home&daddr=13.0213,80.2231",
        "https://www.google.com/maps/dir/?api=1&destination=13.0213,80.2231",
        "https://www.google.com/maps?q=13.0213+,+80.2231",
    ],
)
def test_extracts_every_supported_format(url: str) -> None:
    assert extract_coordinates(url) == PLACE


def test_place_data_wins_over_map_centre() -> None:
    # `@` is the viewport centre; `!3d!4d` is the pinned place.
    url = "https://www.google.com/maps/place/X/@13.5,80.9,15z/data=!3d13.0213!4d80.2231"
    assert extract_coordinates(url) == PLACE


def test_negative_coordinates() -> None:
    assert extract_coordinates("https://www.google.com/maps/@-33.8688,151.2093,12z") == (
        -33.8688,
        151.2093,
    )


@pytest.mark.parametrize(
    "url",
    [
        "https://www.google.com/maps/place/Chennai+Central",
        "https://www.google.com/maps?q=Chennai",
        "https://www.google.com/maps/@95.0,80.0,12z",  # latitude out of range
        "https://www.google.com/maps?q=13.02,200.5",  # longitude out of range
    ],
)
def test_no_valid_coordinates(url: str) -> None:
    assert extract_coordinates(url) is None


@pytest.mark.parametrize(
    ("host", "allowed"),
    [
        ("google.com", True),
        ("www.google.com", True),
        ("maps.google.co.in", True),
        ("consent.google.com", True),
        ("maps.app.goo.gl", True),
        ("goo.gl", True),
        ("evilgoogle.com", False),
        ("google.com.evil.example", False),
        ("maps.app.goo.gl.evil.example", False),
        ("example.com", False),
        ("127.0.0.1", False),
    ],
)
def test_google_host_allowlist(host: str, allowed: bool) -> None:
    assert is_google_host(host) is allowed


def test_tamil_nadu_bounding_box() -> None:
    assert is_outside_tamil_nadu(*PLACE) is False
    assert is_outside_tamil_nadu(28.6139, 77.2090) is True  # Delhi


# ------------------------------------------------------------- resolver --


def _resolver(redirects: FakeRedirects, **kwargs) -> MapsLinkResolver:
    return MapsLinkResolver(redirects.fetch, **kwargs)


async def test_full_link_is_parsed_without_any_fetch() -> None:
    redirects = FakeRedirects()
    assert await _resolver(redirects).resolve("https://www.google.com/maps?q=13.0213,80.2231") == PLACE
    assert redirects.calls == []


async def test_link_without_scheme_is_accepted() -> None:
    redirects = FakeRedirects()
    assert await _resolver(redirects).resolve("google.com/maps/@13.0213,80.2231,17z") == PLACE


async def test_short_link_follows_redirects_to_google() -> None:
    redirects = FakeRedirects()
    redirects.routes = {
        "https://maps.app.goo.gl/AbCd123": (302, "https://maps.google.com/?cid=42"),
        "https://maps.google.com/?cid=42": (
            301,
            "https://www.google.com/maps/place/X/data=!3d13.0213!4d80.2231",
        ),
    }
    assert await _resolver(redirects).resolve("https://maps.app.goo.gl/AbCd123") == PLACE
    assert redirects.calls == ["https://maps.app.goo.gl/AbCd123", "https://maps.google.com/?cid=42"]


async def test_goo_gl_maps_short_link() -> None:
    redirects = FakeRedirects()
    redirects.routes = {
        "https://goo.gl/maps/xyz": (302, "https://www.google.com/maps/@13.0213,80.2231,17z"),
    }
    assert await _resolver(redirects).resolve("goo.gl/maps/xyz") == PLACE


async def test_consent_page_is_unwrapped() -> None:
    redirects = FakeRedirects()
    target = "https%3A%2F%2Fwww.google.com%2Fmaps%2F%4013.0213%2C80.2231%2C17z"
    redirects.routes = {
        "https://maps.app.goo.gl/c": (
            302,
            f"https://consent.google.com/m?continue={target}&gl=IN",
        ),
    }
    assert await _resolver(redirects).resolve("https://maps.app.goo.gl/c") == PLACE
    assert redirects.calls == ["https://maps.app.goo.gl/c"]


async def test_redirect_to_non_google_host_is_refused() -> None:
    redirects = FakeRedirects()
    redirects.routes = {
        "https://maps.app.goo.gl/evil": (302, "http://169.254.169.254/latest/?q=13.0,80.2"),
    }
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects).resolve("https://maps.app.goo.gl/evil")
    # The non-Google target was never fetched.
    assert redirects.calls == ["https://maps.app.goo.gl/evil"]


async def test_redirect_to_lookalike_host_is_refused() -> None:
    redirects = FakeRedirects()
    redirects.routes = {
        "https://maps.app.goo.gl/x": (302, "https://google.com.evil.example/maps/@13.0,80.2,1z"),
    }
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects).resolve("https://maps.app.goo.gl/x")


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/maps?q=13.0213,80.2231",  # not Google, even with coordinates
        "https://user:pw@maps.app.goo.gl/abc",  # credentials in the URL
        "https://maps.app.goo.gl:8443/abc",  # non-default port
        "ftp://www.google.com/maps/@13.0213,80.2231,17z",
        "javascript:alert(1)",
        "not a link at all",
    ],
)
async def test_unsafe_or_foreign_links_are_rejected(url: str) -> None:
    redirects = FakeRedirects()
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects).resolve(url)
    assert redirects.calls == []


async def test_full_google_link_without_coordinates_is_not_fetched() -> None:
    redirects = FakeRedirects()
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects).resolve("https://www.google.com/maps/place/Chennai")
    assert redirects.calls == []


async def test_redirect_limit() -> None:
    redirects = FakeRedirects()
    redirects.routes = {
        f"https://maps.app.goo.gl/{i}": (302, f"https://maps.app.goo.gl/{i + 1}") for i in range(10)
    }
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects, max_redirects=5).resolve("https://maps.app.goo.gl/0")
    assert len(redirects.calls) == 5


async def test_short_link_that_does_not_redirect() -> None:
    redirects = FakeRedirects()  # every fetch answers 404
    with pytest.raises(InvalidMapsLinkError):
        await _resolver(redirects).resolve("https://maps.app.goo.gl/missing")


async def test_total_timeout() -> None:
    async def slow_fetch(url: str) -> tuple[int, str | None]:
        await asyncio.sleep(1)
        return 302, "https://www.google.com/maps/@13.0213,80.2231,17z"

    resolver = MapsLinkResolver(slow_fetch, timeout_seconds=0.05)
    with pytest.raises(InvalidMapsLinkError):
        await resolver.resolve("https://maps.app.goo.gl/slow")


# --------------------------------------------------------------- endpoint --


async def test_parse_maps_link_endpoint(client, geocoder, redirects) -> None:
    redirects.routes = {
        "https://maps.app.goo.gl/AbCd": (302, "https://www.google.com/maps/@13.0213,80.2231,17z"),
    }
    response = await client.post(
        f"{API}/geo/parse-maps-link", json={"url": " https://maps.app.goo.gl/AbCd "}
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "lat": 13.0213,
        "lng": 80.2231,
        "areaName": "Saidapet, Chennai",
        "displayName": "Jones Road, Saidapet, Chennai, Tamil Nadu, 600015, India",
        "outsideTamilNadu": False,
    }


async def test_parse_maps_link_outside_tamil_nadu_is_a_soft_warning(client) -> None:
    response = await client.post(
        f"{API}/geo/parse-maps-link", json={"url": "https://www.google.com/maps?q=28.6139,77.2090"}
    )
    assert response.status_code == 200
    assert response.json()["outsideTamilNadu"] is True


async def test_parse_maps_link_keeps_coordinates_when_geocoder_is_down(client, geocoder) -> None:
    geocoder.fail = True
    response = await client.post(
        f"{API}/geo/parse-maps-link", json={"url": "https://www.google.com/maps?q=13.0213,80.2231"}
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["lat"], body["lng"]) == PLACE
    assert body["areaName"] == "13.0213, 80.2231"


async def test_parse_maps_link_invalid(client) -> None:
    response = await client.post(
        f"{API}/geo/parse-maps-link", json={"url": "https://www.google.com/maps/place/Chennai"}
    )
    assert response.status_code == 422
    assert response.json()["code"] == "INVALID_MAPS_LINK"
