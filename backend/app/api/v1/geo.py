"""Location helpers: reverse geocoding, place search and Google Maps link parsing.

No sign-in needed; all are rate limited per device (and per user when
signed in) and share the Nominatim 1 request/second spacing and caches.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import GeoServiceDep, limit_geo
from app.schemas.common import ErrorResponse
from app.schemas.geo import (
    MapsLinkRead,
    MapsLinkRequest,
    PlaceSearchRead,
    ReverseGeocodeRead,
    SearchLanguage,
)

router = APIRouter(prefix="/geo", tags=["geo"], dependencies=[Depends(limit_geo)])

_RATE_LIMITED = {429: {"model": ErrorResponse, "description": "RATE_LIMITED (Retry-After)"}}


@router.get(
    "/reverse",
    response_model=ReverseGeocodeRead,
    responses={
        **_RATE_LIMITED,
        503: {"model": ErrorResponse, "description": "GEOCODING_UNAVAILABLE"},
    },
    summary="Area name for a point (Nominatim, cached)",
)
async def reverse_geocode(
    lat: Annotated[float, Query(ge=-90, le=90, allow_inf_nan=False)],
    lng: Annotated[float, Query(ge=-180, le=180, allow_inf_nan=False)],
    service: GeoServiceDep,
) -> ReverseGeocodeRead:
    return await service.reverse(lat, lng)


@router.get(
    "/search",
    response_model=PlaceSearchRead,
    responses={
        **_RATE_LIMITED,
        503: {"model": ErrorResponse, "description": "GEOCODING_UNAVAILABLE"},
    },
    summary="Find places by name (Nominatim, India, Tamil Nadu first; cached)",
)
async def search_places(
    q: Annotated[str, Query(min_length=3, max_length=200)],
    service: GeoServiceDep,
    lang: Annotated[SearchLanguage, Query()] = "en",
) -> PlaceSearchRead:
    if len(q.strip()) < 3:
        return PlaceSearchRead(items=[])
    return await service.search(q, lang)


@router.post(
    "/parse-maps-link",
    response_model=MapsLinkRead,
    responses={
        **_RATE_LIMITED,
        422: {"model": ErrorResponse, "description": "INVALID_MAPS_LINK"},
    },
    summary="Extract coordinates from a Google Maps link (incl. short links)",
)
async def parse_maps_link(payload: MapsLinkRequest, service: GeoServiceDep) -> MapsLinkRead:
    return await service.parse_maps_link(payload.url)
