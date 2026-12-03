"""Anonymous device identity: the `cv_did` cookie.

Endpoints that work without sign-in (AI preview, geocoding) are rate limited
per device rather than per IP, because behind the Vite proxy and the dev
tunnel every request arrives from the same address. The middleware gives
every browser a random 128-bit id on its first request; the same request
already counts against that id (`request.state.device_id`).

The id is not a secret and identifies nobody: it only groups requests from
one browser for rate limiting.
"""

import re
import secrets

from fastapi import FastAPI, Request
from starlette.middleware.base import RequestResponseEndpoint
from starlette.responses import Response

from app.core.config import Settings

# token_urlsafe(16) -> 22 chars of [A-Za-z0-9_-] (128 random bits).
_DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{22}$")
_DEVICE_ID_BYTES = 16


def new_device_id() -> str:
    return secrets.token_urlsafe(_DEVICE_ID_BYTES)


def is_valid_device_id(value: str | None) -> bool:
    return value is not None and _DEVICE_ID_RE.fullmatch(value) is not None


def device_id_of(request: Request) -> str:
    """The caller's device id (set by the middleware for every request)."""
    device_id = getattr(request.state, "device_id", None)
    # Without the middleware every request is its own "device" (never shared).
    return device_id if isinstance(device_id, str) else new_device_id()


def install_device_cookie_middleware(app: FastAPI, settings: Settings) -> None:
    cookie_name = settings.device_cookie_name
    max_age = settings.device_cookie_max_age_days * 86400

    @app.middleware("http")
    async def device_cookie(request: Request, call_next: RequestResponseEndpoint) -> Response:
        current = request.cookies.get(cookie_name)
        issued: str | None = None
        if not is_valid_device_id(current):
            issued = new_device_id()
        request.state.device_id = issued or current
        response = await call_next(request)
        if issued is not None:
            response.set_cookie(
                key=cookie_name,
                value=issued,
                max_age=max_age,
                path="/",
                httponly=True,
                samesite="lax",
                secure=settings.cookie_secure,
            )
        return response
