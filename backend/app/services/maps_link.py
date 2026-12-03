"""Extract coordinates from a pasted Google Maps link (spec §7.3).

Supported forms:

* `.../place/...!3d13.0213!4d80.2231...` (place data: the most precise, tried first)
* `?q=`, `?query=`, `?ll=`, `?daddr=`, `?destination=` holding "lat,lng"
  (optionally prefixed with `loc:`)
* `.../@13.0213,80.2231,17z` (the map's centre)
* `consent.google.com/...?continue=<url>`: the wrapped URL is parsed instead.
* Short links (`maps.app.goo.gl/...`, `goo.gl/maps/...`): redirects are
  followed **manually**, at most `MAPS_LINK_MAX_REDIRECTS` hops within
  `MAPS_LINK_TIMEOUT_SECONDS` in total, and only ever to Google hosts
  (`goo.gl`, `maps.app.goo.gl`, `google.<tld>` and its subdomains), over the
  default port and without credentials in the URL. A pasted full Google URL
  is never fetched: if its text has no coordinates, it is rejected.

Anything else is a 422 `INVALID_MAPS_LINK`.
"""

import asyncio
import logging
import re
from collections.abc import Awaitable, Callable
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

import httpx

from app.core.errors import InvalidMapsLinkError

logger = logging.getLogger(__name__)

# (url) -> (HTTP status, Location header or None). Never follows redirects itself.
RedirectFetch = Callable[[str], Awaitable[tuple[int, str | None]]]

SHORT_LINK_HOSTS = frozenset({"maps.app.goo.gl", "goo.gl"})
# google.com, google.co.in, maps.google.com, www.google.com.au, consent.google.com ...
_GOOGLE_HOST_RE = re.compile(r"^(?:[a-z0-9-]+\.)*google\.[a-z]{2,3}(?:\.[a-z]{2})?$")
_REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
_COORDINATE_PARAMS = ("q", "query", "ll", "daddr", "destination")
_MAX_CONSENT_UNWRAPS = 3

_NUMBER = r"(-?\d{1,3}(?:\.\d+)?)"
_PLACE_RE = re.compile(rf"!3d{_NUMBER}!4d{_NUMBER}")
_AT_RE = re.compile(rf"@{_NUMBER},{_NUMBER}")
_PAIR_RE = re.compile(rf"^\s*(?:loc:\s*)?{_NUMBER}\s*,\s*{_NUMBER}")

# Approximate bounding box of Tamil Nadu (soft warning only).
TAMIL_NADU_BOUNDS = (8.0, 13.6, 76.2, 80.4)  # south, north, west, east


def is_outside_tamil_nadu(lat: float, lng: float) -> bool:
    south, north, west, east = TAMIL_NADU_BOUNDS
    return not (south <= lat <= north and west <= lng <= east)


def is_google_host(host: str) -> bool:
    host = host.lower().rstrip(".")
    return host in SHORT_LINK_HOSTS or _GOOGLE_HOST_RE.fullmatch(host) is not None


def _is_short_link(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if host == "maps.app.goo.gl":
        return True
    return host == "goo.gl" and parts.path.startswith("/maps")


def _valid_pair(lat_text: str, lng_text: str) -> tuple[float, float] | None:
    lat, lng = float(lat_text), float(lng_text)
    if -90 <= lat <= 90 and -180 <= lng <= 180:
        return lat, lng
    return None


def extract_coordinates(url: str) -> tuple[float, float] | None:
    """Coordinates written in a Maps URL, or None. Does no network I/O."""
    parts = urlsplit(url)
    decoded = unquote(url)

    for match in _PLACE_RE.finditer(decoded):
        pair = _valid_pair(match.group(1), match.group(2))
        if pair is not None:
            return pair

    params = parse_qs(parts.query)
    for name in _COORDINATE_PARAMS:
        for value in params.get(name, []):
            match = _PAIR_RE.match(value)
            if match is not None:
                pair = _valid_pair(match.group(1), match.group(2))
                if pair is not None:
                    return pair

    for match in _AT_RE.finditer(unquote(parts.path)):
        pair = _valid_pair(match.group(1), match.group(2))
        if pair is not None:
            return pair
    return None


def normalize_url(raw: str) -> str:
    """Accept links pasted without a scheme ("maps.app.goo.gl/abc")."""
    text = raw.strip()
    if "://" not in text:
        text = "https://" + text.lstrip("/")
    return text


def _require_google(url: str) -> None:
    """Refuse anything but plain http(s) URLs on Google hosts."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise InvalidMapsLinkError("That doesn't look like a Google Maps link") from None
    host = parts.hostname or ""
    if (
        parts.scheme not in {"http", "https"}
        or not host
        or port is not None
        or parts.username is not None
        or parts.password is not None
        or not is_google_host(host)
    ):
        raise InvalidMapsLinkError("That doesn't look like a Google Maps link")


def _unwrap_consent(url: str) -> str:
    """`consent.google.com/...?continue=<url>` -> `<url>` (possibly nested)."""
    for _ in range(_MAX_CONSENT_UNWRAPS):
        parts = urlsplit(url)
        if (parts.hostname or "").lower() != "consent.google.com":
            return url
        target = parse_qs(parts.query).get("continue")
        if not target:
            return url
        url = target[0]
    return url


class MapsLinkResolver:
    def __init__(
        self, fetch: RedirectFetch, *, max_redirects: int = 5, timeout_seconds: float = 3.0
    ) -> None:
        self._fetch = fetch
        self._max_redirects = max_redirects
        self._timeout = timeout_seconds

    async def resolve(self, raw_url: str) -> tuple[float, float]:
        """`(lat, lng)` from the link, or `InvalidMapsLinkError`."""
        try:
            return await asyncio.wait_for(self._resolve(normalize_url(raw_url)), self._timeout)
        except TimeoutError:
            raise InvalidMapsLinkError(
                "That link took too long to open; paste the full Google Maps link instead"
            ) from None

    async def _resolve(self, url: str) -> tuple[float, float]:
        followed_short_link = False
        hops = 0
        while True:
            url = _unwrap_consent(url)
            _require_google(url)
            coordinates = extract_coordinates(url)
            if coordinates is not None:
                return coordinates
            # Only a short link (or the chain it started) is ever fetched.
            if not (followed_short_link or _is_short_link(url)):
                break
            if hops >= self._max_redirects:
                break
            followed_short_link = True
            status, location = await self._fetch(url)
            if status not in _REDIRECT_STATUSES or not location:
                break
            url = urljoin(url, location)
            hops += 1
        raise InvalidMapsLinkError("No coordinates found in that Google Maps link")


def make_httpx_redirect_fetch(timeout_seconds: float, user_agent: str) -> RedirectFetch:
    """A `RedirectFetch` that issues one GET without following redirects and
    without reading the body."""

    async def fetch(url: str) -> tuple[int, str | None]:
        try:
            async with (
                httpx.AsyncClient(
                    follow_redirects=False,
                    timeout=timeout_seconds,
                    headers={"User-Agent": user_agent},
                ) as client,
                client.stream("GET", url) as response,
            ):
                return response.status_code, response.headers.get("location")
        except httpx.HTTPError as exc:
            logger.info("maps link fetch failed error=%s", type(exc).__name__)
            raise InvalidMapsLinkError("Couldn't open that link; check it and try again") from None

    return fetch
