"""Reverse geocoding, place search and Google Maps link parsing."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import CamelModel, UtcDatetime

MAX_MAPS_URL_LENGTH = 2048


class Place(BaseModel):
    """What the geocoder knows about a point. Both fields are None when it
    has no address there (e.g. at sea)."""

    area_name: str | None = None
    display_name: str | None = None


class GeocodeCacheDocument(CamelModel):
    """A document in `geocode_cache`, keyed by `_id` = rounded "lat,lng"."""

    area_name: str | None = None
    display_name: str | None = None
    created_at: UtcDatetime


class ReverseGeocodeRead(CamelModel):
    """`GET /api/v1/geo/reverse` → `{lat, lng, areaName, displayName}`."""

    lat: float
    lng: float
    area_name: str
    display_name: str


class MapsLinkRequest(CamelModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    url: str = Field(min_length=1, max_length=MAX_MAPS_URL_LENGTH)


class MapsLinkRead(ReverseGeocodeRead):
    """`POST /api/v1/geo/parse-maps-link` → `{lat, lng, areaName, displayName,
    outsideTamilNadu}`. Outside Tamil Nadu is a soft warning, not an error."""

    outside_tamil_nadu: bool


SearchLanguage = Literal["en", "ta"]


class PlaceSearchResult(CamelModel):
    """One place from `GET /api/v1/geo/search`."""

    lat: float
    lng: float
    area_name: str
    display_name: str
    outside_tamil_nadu: bool


class PlaceSearchRead(CamelModel):
    """`GET /api/v1/geo/search?q=&lang=` → `{items}` (best match first, may be empty)."""

    items: list[PlaceSearchResult]


class GeocodeSearchCacheDocument(CamelModel):
    """A document in `geocode_search_cache`, keyed by `_id` = "lang:normalised query"."""

    items: list[PlaceSearchResult]
    created_at: UtcDatetime
