"""User, session and auth request/response schemas."""

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.domain.enums import Role
from app.schemas.common import CamelModel, UtcDatetime

# Pragmatic check (no extra dependency): one "@", no spaces, a dotted domain.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s.]+$")
DEV_GOOGLE_SUB_PREFIX = "dev:"


def normalize_email(value: str) -> str:
    return value.strip().lower()


class UserRead(CamelModel):
    """The public User shape: `{id, email, name, picture, role}`."""

    id: str
    email: str
    name: str
    picture: str | None = None
    role: Role


class CurrentUser(UserRead):
    """The signed-in caller, resolved from the session cookie."""

    @property
    def is_admin(self) -> bool:
        return self.role == Role.ADMIN

    def to_read(self) -> UserRead:
        return UserRead.model_validate(self.model_dump())


class UserDocument(CamelModel):
    """A document in the `users` collection (`id` is the stringified `_id`)."""

    id: str
    google_sub: str
    email: str
    name: str
    picture: str | None = None
    role: Role
    created_at: UtcDatetime
    last_login_at: UtcDatetime

    def to_current_user(self) -> CurrentUser:
        return CurrentUser(
            id=self.id, email=self.email, name=self.name, picture=self.picture, role=self.role
        )


class UserLogin(BaseModel):
    """Verified identity handed from the auth service to the repository."""

    google_sub: str
    email: str
    name: str
    picture: str | None = None
    role: Role


class SessionClaims(BaseModel):
    """Claims carried by the `cv_session` JWT."""

    sub: str
    email: str
    role: Role
    iat: int
    exp: int


class AuthConfigRead(CamelModel):
    """Body of `GET /api/v1/auth/config` (public)."""

    google_client_id: str | None
    dev_login_enabled: bool


class GoogleLoginRequest(CamelModel):
    """Body of `POST /api/v1/auth/google`: the Google Identity Services ID token."""

    credential: str = Field(min_length=1, max_length=8192)


class DevLoginRequest(CamelModel):
    """Body of `POST /api/v1/auth/dev-login` (only when AUTH_DEV_LOGIN=true)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(min_length=3, max_length=254)
    name: str | None = Field(default=None, max_length=100)

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value: str) -> str:
        if not _EMAIL_RE.match(value):
            raise ValueError("email must be a valid email address")
        return normalize_email(value)

    @field_validator("name")
    @classmethod
    def _blank_name_is_none(cls, value: str | None) -> str | None:
        return value or None
