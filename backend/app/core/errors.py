"""Application errors and the handlers that render them as `{detail, code}`.

Request validation errors (422) deliberately keep FastAPI's default body.
"""

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pymongo.errors import ConnectionFailure
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class AppError(Exception):
    """Base class for errors that map onto an HTTP response."""

    code: str = "APP_ERROR"
    status_code: int = 400

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        if status_code is not None:
            self.status_code = status_code


class NotFoundError(AppError):
    code = "NOT_FOUND"
    status_code = 404


class InvalidTransitionError(AppError):
    code = "INVALID_STATUS_TRANSITION"
    status_code = 409


class ConcurrencyConflictError(AppError):
    code = "VERSION_CONFLICT"
    status_code = 409


class ServiceUnavailableError(AppError):
    code = "SERVICE_UNAVAILABLE"
    status_code = 503


class NotAuthenticatedError(AppError):
    """No valid session cookie (missing, malformed, expired, or unknown user)."""

    code = "NOT_AUTHENTICATED"
    status_code = 401


class ForbiddenError(AppError):
    code = "FORBIDDEN"
    status_code = 403


class InvalidGoogleTokenError(AppError):
    code = "INVALID_GOOGLE_TOKEN"
    status_code = 401


class AuthNotConfiguredError(AppError):
    code = "AUTH_NOT_CONFIGURED"
    status_code = 503


class InvalidIdempotencyKeyError(AppError):
    code = "INVALID_IDEMPOTENCY_KEY"
    status_code = 422


class IdempotencyKeyReusedError(AppError):
    """The key was already used by this user for a different request body."""

    code = "IDEMPOTENCY_KEY_REUSED"
    status_code = 409


class RateLimitedError(AppError):
    """Too many requests in the current window; carries a `Retry-After` header."""

    code = "RATE_LIMITED"
    status_code = 429

    def __init__(self, message: str, *, retry_after_seconds: int) -> None:
        super().__init__(message)
        self.retry_after_seconds = max(1, int(retry_after_seconds))
        self.headers = {"Retry-After": str(self.retry_after_seconds)}


class InvalidMapsLinkError(AppError):
    """No coordinates could be extracted from a pasted Google Maps link."""

    code = "INVALID_MAPS_LINK"
    status_code = 422


class GeocodingUnavailableError(AppError):
    """The reverse geocoder (Nominatim) did not answer in time."""

    code = "GEOCODING_UNAVAILABLE"
    status_code = 503


class PhotoTooLargeError(AppError):
    code = "PHOTO_TOO_LARGE"
    status_code = 413


class PhotoUnsupportedTypeError(AppError):
    """Magic bytes are not JPEG, PNG or WebP (the file name and MIME are ignored)."""

    code = "PHOTO_UNSUPPORTED_TYPE"
    status_code = 415


class PhotoInvalidError(AppError):
    code = "PHOTO_INVALID"
    status_code = 422


class PhotoNotFoundError(AppError):
    """The photo is not an unused upload of this user (unknown, someone else's, or already attached)."""

    code = "PHOTO_NOT_FOUND"
    status_code = 422


class PhotoUploadFailedError(AppError):
    """Cloudinary rejected or did not answer the upload (an upstream failure)."""

    code = "PHOTO_UPLOAD_FAILED"
    status_code = 502


class MediaNotConfiguredError(AppError):
    code = "MEDIA_NOT_CONFIGURED"
    status_code = 503


def _error_body(detail: str, code: str) -> dict[str, str]:
    return {"detail": detail, "code": code}


async def _app_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)
    return JSONResponse(
        status_code=exc.status_code,
        content=_error_body(exc.message, exc.code),
        headers=getattr(exc, "headers", None),
    )


async def _http_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    detail = exc.detail if isinstance(exc.detail, str) else "HTTP error"
    return JSONResponse(
        status_code=exc.status_code,
        content=_error_body(detail, f"HTTP_{exc.status_code}"),
        headers=getattr(exc, "headers", None),
    )


async def _database_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("database unavailable path=%s error=%s", request.url.path, exc)
    return JSONResponse(
        status_code=503,
        content=_error_body("Database unavailable, please retry shortly", "DATABASE_UNAVAILABLE"),
    )


async def _unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("unhandled error path=%s", request.url.path, exc_info=exc)
    return JSONResponse(
        status_code=500,
        content=_error_body("Internal server error", "INTERNAL_ERROR"),
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error_handler)
    app.add_exception_handler(StarletteHTTPException, _http_error_handler)
    app.add_exception_handler(ConnectionFailure, _database_error_handler)
    app.add_exception_handler(Exception, _unhandled_error_handler)
