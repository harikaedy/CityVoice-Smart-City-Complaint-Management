"""Reverse geocoding through OpenStreetMap Nominatim, with a Mongo cache.

Nominatim's usage policy asks for at most 1 request per second, an
application User-Agent and caching:

* `NominatimClient` spaces its calls at least `NOMINATIM_MIN_INTERVAL_SECONDS`
  apart for the whole process (one shared instance), and sends the generic
  User-Agent `CityVoice/1.0` (no personal or contact data).
* `GeoService` caches answers in `geocode_cache` by coordinates rounded to
  4 decimals for `GEOCODE_CACHE_TTL_DAYS`.

`areaName` is a readable "Locality, City" built from the address fields
(suburb / neighbourhood / city_district, then city / town / village).
"""

import asyncio
import logging
import time
from typing import Any, Protocol

import httpx

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import GeocodingUnavailableError
from app.repositories.geocode_cache_repository import GeocodeCacheRepository, cache_key
from app.repositories.geocode_search_cache_repository import (
    GeocodeSearchCacheRepository,
    normalise_query,
    search_cache_key,
)
from app.schemas.geo import (
    GeocodeCacheDocument,
    GeocodeSearchCacheDocument,
    MapsLinkRead,
    Place,
    PlaceSearchRead,
    PlaceSearchResult,
    ReverseGeocodeRead,
)
from app.services.maps_link import TAMIL_NADU_BOUNDS, MapsLinkResolver, is_outside_tamil_nadu

logger = logging.getLogger(__name__)

_LOCALITY_FIELDS = ("suburb", "neighbourhood", "city_district")
_CITY_FIELDS = ("city", "town", "village")


class Geocoder(Protocol):
    async def reverse(self, lat: float, lng: float) -> dict[str, Any]:
        """Nominatim's jsonv2 reverse answer; raises `GeocodingUnavailableError`."""
        ...

    async def search(self, query: str, lang: str, limit: int) -> list[dict[str, Any]]:
        """Nominatim's jsonv2 search answer; raises `GeocodingUnavailableError`."""
        ...


# Nominatim viewbox is "west,north,east,south"; bounded=0 *prefers* Tamil Nadu
# without excluding the rest of India.
_TN_SOUTH, _TN_NORTH, _TN_WEST, _TN_EAST = TAMIL_NADU_BOUNDS
_TN_VIEWBOX = f"{_TN_WEST},{_TN_NORTH},{_TN_EAST},{_TN_SOUTH}"


class NominatimClient:
    """Process-wide Nominatim client: one instance per process (see deps)."""

    def __init__(self, settings: Settings) -> None:
        self._url = settings.nominatim_url
        self._search_url = settings.nominatim_search_url
        self._user_agent = settings.nominatim_user_agent
        self._timeout = settings.nominatim_timeout_seconds
        self._interval = settings.nominatim_min_interval_seconds
        self._next_slot = 0.0

    async def _throttle(self) -> None:
        # Reserving a slot is synchronous (no await between read and write),
        # so concurrent callers on the event loop always get distinct slots.
        now = time.monotonic()
        slot = max(now, self._next_slot)
        self._next_slot = slot + self._interval
        if slot > now:
            await asyncio.sleep(slot - now)

    async def reverse(self, lat: float, lng: float) -> dict[str, Any]:
        await self._throttle()
        params: dict[str, str | int | float] = {
            "format": "jsonv2",
            "lat": lat,
            "lon": lng,
            "zoom": 16,
            "addressdetails": 1,
            "accept-language": "en",
        }
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, headers={"User-Agent": self._user_agent}
            ) as client:
                response = await client.get(self._url, params=params)
            response.raise_for_status()
            data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("nominatim reverse failed error=%s", type(exc).__name__)
            raise GeocodingUnavailableError(
                "Location lookup is unavailable right now; type the place instead"
            ) from None
        if not isinstance(data, dict):
            raise GeocodingUnavailableError("Location lookup returned an unexpected answer")
        return data

    async def search(self, query: str, lang: str, limit: int) -> list[dict[str, Any]]:
        await self._throttle()  # shares the 1 request/second slot with reverse()
        params: dict[str, str | int] = {
            "format": "jsonv2",
            "q": query,
            "limit": limit,
            "addressdetails": 1,
            "countrycodes": "in",
            "viewbox": _TN_VIEWBOX,
            "bounded": 0,
            "accept-language": lang,
        }
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, headers={"User-Agent": self._user_agent}
            ) as client:
                response = await client.get(self._search_url, params=params)
            response.raise_for_status()
            data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("nominatim search failed error=%s", type(exc).__name__)
            raise GeocodingUnavailableError(
                "Place search is unavailable right now; drop the pin on the map instead"
            ) from None
        if not isinstance(data, list):
            raise GeocodingUnavailableError("Place search returned an unexpected answer")
        return data


def _first(address: dict[str, Any], fields: tuple[str, ...]) -> str | None:
    for name in fields:
        value = address.get(name)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def place_from_nominatim(data: dict[str, Any]) -> Place:
    """Readable names from a Nominatim jsonv2 answer (no address -> empty Place)."""
    address = data.get("address")
    if data.get("error") or not isinstance(address, dict):
        return Place()
    parts: list[str] = []
    for part in (_first(address, _LOCALITY_FIELDS), _first(address, _CITY_FIELDS)):
        if part and part not in parts:
            parts.append(part)
    display = data.get("display_name")
    return Place(
        area_name=", ".join(parts) or None,
        display_name=display.strip() if isinstance(display, str) and display.strip() else None,
    )


def coordinates_label(lat: float, lng: float) -> str:
    return f"{lat:.4f}, {lng:.4f}"


class GeoService:
    def __init__(
        self,
        *,
        cache: GeocodeCacheRepository,
        geocoder: Geocoder,
        resolver: MapsLinkResolver | None = None,
        search_cache: GeocodeSearchCacheRepository | None = None,
        search_limit: int = 5,
        clock: Clock = utcnow,
    ) -> None:
        self._cache = cache
        self._geocoder = geocoder
        self._resolver = resolver
        self._search_cache = search_cache
        self._search_limit = search_limit
        self._clock = clock

    async def search(self, query: str, lang: str) -> PlaceSearchRead:
        """Places matching `query` (best first), cached per language and query.

        Raises `GeocodingUnavailableError` when Nominatim doesn't answer
        (failures are not cached). Unusable entries in the answer are skipped."""
        if self._search_cache is None:  # pragma: no cover - always wired in deps
            raise RuntimeError("GeoService was built without a search cache")
        text = normalise_query(query)
        key = search_cache_key(text, lang)
        cached = await self._search_cache.get(key)
        if cached is not None:
            return PlaceSearchRead(items=cached.items)

        items: list[PlaceSearchResult] = []
        seen: set[str] = set()
        for entry in await self._geocoder.search(text, lang, self._search_limit):
            try:
                lat, lng = float(entry["lat"]), float(entry["lon"])
            except (KeyError, TypeError, ValueError):
                continue
            if not (-90 <= lat <= 90 and -180 <= lng <= 180):
                continue
            point = cache_key(lat, lng)
            if point in seen:
                continue
            seen.add(point)
            # place_from_nominatim needs an address block; search answers may
            # lack one, so take display_name from the entry itself.
            place = place_from_nominatim(entry)
            raw_display = entry.get("display_name")
            display = raw_display.strip() if isinstance(raw_display, str) else ""
            area = place.area_name or display.split(",")[0].strip() or coordinates_label(lat, lng)
            items.append(
                PlaceSearchResult(
                    lat=lat,
                    lng=lng,
                    area_name=area,
                    display_name=display or area,
                    outside_tamil_nadu=is_outside_tamil_nadu(lat, lng),
                )
            )

        await self._search_cache.put(
            key, GeocodeSearchCacheDocument(items=items, created_at=self._clock())
        )
        return PlaceSearchRead(items=items)

    async def lookup(self, lat: float, lng: float) -> Place:
        """Cached place for a point; calls Nominatim on a miss.

        Raises `GeocodingUnavailableError` when Nominatim doesn't answer
        (failures are not cached)."""
        key = cache_key(lat, lng)
        cached = await self._cache.get(key)
        if cached is not None:
            return Place(area_name=cached.area_name, display_name=cached.display_name)
        place = place_from_nominatim(await self._geocoder.reverse(lat, lng))
        await self._cache.put(
            key,
            GeocodeCacheDocument(
                area_name=place.area_name,
                display_name=place.display_name,
                created_at=self._clock(),
            ),
        )
        return place

    async def area_name_best_effort(self, lat: float, lng: float, timeout: float) -> str | None:
        """Area name for a complaint: cache, else a reverse geocode within
        `timeout`; None on any failure. Never raises."""
        try:
            place = await asyncio.wait_for(self.lookup(lat, lng), timeout)
        except Exception as exc:  # best effort: a complaint never fails on this
            logger.info("area name lookup skipped error=%s", type(exc).__name__)
            return None
        return place.area_name

    async def reverse(self, lat: float, lng: float) -> ReverseGeocodeRead:
        place = await self.lookup(lat, lng)
        area = place.area_name or coordinates_label(lat, lng)
        return ReverseGeocodeRead(
            lat=lat, lng=lng, area_name=area, display_name=place.display_name or area
        )

    async def parse_maps_link(self, url: str) -> MapsLinkRead:
        if self._resolver is None:  # pragma: no cover - always wired in deps
            raise RuntimeError("GeoService was built without a MapsLinkResolver")
        lat, lng = await self._resolver.resolve(url)
        # The coordinates are what matters; a geocoder outage only loses the name.
        try:
            place = await self.lookup(lat, lng)
        except GeocodingUnavailableError:
            place = Place()
        area = place.area_name or coordinates_label(lat, lng)
        return MapsLinkRead(
            lat=lat,
            lng=lng,
            area_name=area,
            display_name=place.display_name or area,
            outside_tamil_nadu=is_outside_tamil_nadu(lat, lng),
        )
