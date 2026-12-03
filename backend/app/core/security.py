"""Session tokens (HS256 JWT) and the httpOnly session cookie.

Never log the token, the Google credential or the secret.
"""

import logging
import secrets
import threading
from datetime import datetime, timedelta

import jwt
from pydantic import ValidationError
from starlette.responses import Response

from app.core.config import Settings
from app.schemas.user import CurrentUser, SessionClaims

logger = logging.getLogger(__name__)

JWT_ALGORITHM = "HS256"
_REQUIRED_CLAIMS = ["sub", "email", "role", "iat", "exp"]

_ephemeral_secret: str | None = None
_secret_lock = threading.Lock()


def session_secret(settings: Settings) -> str:
    """The configured secret, or one random per-process secret (warned once).

    The random fallback only ever happens in development: with
    ENVIRONMENT=production, Settings refuses to load without SESSION_SECRET.
    """
    if settings.session_secret:
        return settings.session_secret
    global _ephemeral_secret
    if _ephemeral_secret is None:
        with _secret_lock:
            if _ephemeral_secret is None:
                _ephemeral_secret = secrets.token_urlsafe(48)
                logger.warning(
                    "SESSION_SECRET is not set; generated a random session secret. "
                    "All sessions reset when the process restarts, and multiple API "
                    "processes will not accept each other's sessions."
                )
    return _ephemeral_secret


def session_ttl_seconds(settings: Settings) -> int:
    return settings.session_ttl_hours * 3600


def create_session_token(user: CurrentUser, settings: Settings, now: datetime) -> str:
    issued_at = int(now.timestamp())
    expires_at = int((now + timedelta(seconds=session_ttl_seconds(settings))).timestamp())
    claims = SessionClaims(
        sub=user.id, email=user.email, role=user.role, iat=issued_at, exp=expires_at
    )
    return jwt.encode(claims.model_dump(mode="json"), session_secret(settings), JWT_ALGORITHM)


def decode_session_token(token: str, settings: Settings) -> SessionClaims | None:
    """Verified claims, or None when the token is malformed, tampered or expired."""
    try:
        payload = jwt.decode(
            token,
            session_secret(settings),
            algorithms=[JWT_ALGORITHM],
            options={"require": _REQUIRED_CLAIMS},
        )
        return SessionClaims.model_validate(payload)
    except (jwt.PyJWTError, ValidationError):
        return None


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=session_ttl_seconds(settings),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )
