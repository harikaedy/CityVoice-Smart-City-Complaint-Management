"""Sign-in use cases: verify a Google ID token (or a demo dev login), upsert
the user with a freshly computed role, and mint the session token.

Never log the credential, the session JWT, emails or the secret; log user ids.
"""

import asyncio
import logging
from collections.abc import Callable
from typing import Any

import google.auth.transport.requests
import requests
from google.oauth2 import id_token

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import AuthNotConfiguredError, InvalidGoogleTokenError, NotFoundError
from app.core.security import create_session_token
from app.domain.rules import role_for_email
from app.repositories.user_repository import UserRepository
from app.schemas.user import (
    DEV_GOOGLE_SUB_PREFIX,
    AuthConfigRead,
    CurrentUser,
    UserLogin,
    normalize_email,
)

logger = logging.getLogger(__name__)

GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})
_INVALID_TOKEN_MESSAGE = "Google sign-in failed: the credential is invalid or expired"

# One pooled HTTP session for fetching Google's signing certs (thread-safe for GETs).
_http_session = requests.Session()

# (credential, audience) -> verified claims. Swappable in tests.
GoogleVerifier = Callable[[str, str], dict[str, Any]]


def verify_google_id_token(credential: str, audience: str) -> dict[str, Any]:
    """Blocking: checks signature, expiry and audience against Google's certs."""
    request = google.auth.transport.requests.Request(session=_http_session)
    claims: dict[str, Any] = id_token.verify_oauth2_token(credential, request, audience=audience)
    return claims


def _display_name(email: str, name: str | None) -> str:
    return (name or "").strip() or email.split("@", 1)[0]


class AuthService:
    def __init__(
        self,
        *,
        users: UserRepository,
        settings: Settings,
        verifier: GoogleVerifier = verify_google_id_token,
        clock: Clock = utcnow,
    ) -> None:
        self._users = users
        self._settings = settings
        self._verify = verifier
        self._clock = clock

    def config(self) -> AuthConfigRead:
        return AuthConfigRead(
            google_client_id=self._settings.google_client_id,
            dev_login_enabled=self._settings.auth_dev_login,
        )

    async def login_with_google(self, credential: str) -> tuple[CurrentUser, str]:
        client_id = self._settings.google_client_id
        if not client_id:
            raise AuthNotConfiguredError("Google sign-in is not configured on this server")
        try:
            claims = await asyncio.to_thread(self._verify, credential, client_id)
        except Exception as exc:  # any verification/transport failure is a bad token
            logger.info("google token rejected reason=%s", type(exc).__name__)
            raise InvalidGoogleTokenError(_INVALID_TOKEN_MESSAGE) from None

        email = claims.get("email")
        subject = claims.get("sub")
        if (
            claims.get("iss") not in GOOGLE_ISSUERS
            or claims.get("email_verified") is not True
            or not isinstance(email, str)
            or not email
            or not isinstance(subject, str)
            or not subject
        ):
            logger.info("google token rejected reason=claims")
            raise InvalidGoogleTokenError(_INVALID_TOKEN_MESSAGE)

        email = normalize_email(email)
        picture = claims.get("picture")
        login = UserLogin(
            google_sub=subject,
            email=email,
            name=_display_name(email, claims.get("name")),
            picture=picture if isinstance(picture, str) and picture else None,
            role=role_for_email(email, self._settings.admin_emails),
        )
        return await self._complete_login(login, relink_email=True, method="google")

    async def dev_login(self, email: str, name: str | None) -> tuple[CurrentUser, str]:
        if not self._settings.auth_dev_login:
            # Indistinguishable from a route that does not exist.
            raise NotFoundError("Not Found", code="HTTP_404")
        email = normalize_email(email)
        login = UserLogin(
            google_sub=f"{DEV_GOOGLE_SUB_PREFIX}{email}",
            email=email,
            name=_display_name(email, name),
            picture=None,
            role=role_for_email(email, self._settings.admin_emails),
        )
        return await self._complete_login(login, relink_email=False, method="dev")

    async def resolve_session_user(self, user_id: str) -> CurrentUser | None:
        user = await self._users.get_by_id(user_id)
        return user.to_current_user() if user is not None else None

    async def _complete_login(
        self, login: UserLogin, *, relink_email: bool, method: str
    ) -> tuple[CurrentUser, str]:
        now = self._clock()
        user = (
            await self._users.upsert_login(login, now, relink_email=relink_email)
        ).to_current_user()
        token = create_session_token(user, self._settings, now)
        logger.info("user signed in user_id=%s role=%s method=%s", user.id, user.role, method)
        return user, token
