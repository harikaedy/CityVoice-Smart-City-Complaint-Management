"""Application settings, loaded from environment variables and `.env`."""

import json
from functools import lru_cache
from typing import Annotated, Any

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CityVoice API"
    log_level: str = "INFO"

    # MongoDB
    mongodb_uri: str = "mongodb://localhost:27017"
    db_name: str = "cityvoice"
    mongo_server_selection_timeout_ms: int = Field(default=5000, ge=100)
    mongo_use_transactions: bool = True

    # Mistral triage
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"
    triage_timeout_seconds: float = Field(default=8.0, gt=0)

    # HTTP. Accepts a JSON list or a comma-separated string in the env.
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    # Transactional outbox relay
    outbox_relay_enabled: bool = True
    outbox_poll_interval_seconds: float = Field(default=1.0, gt=0)
    outbox_batch_size: int = Field(default=20, ge=1, le=500)
    outbox_lease_seconds: int = Field(default=30, ge=1)
    outbox_max_attempts: int = Field(default=8, ge=1)
    # Deferred re-triage (`complaint.triage_requested`): relay deliveries before
    # giving up and keeping the fallback triage. With the relay's backoff
    # (2, 4, ... 300 s) 20 attempts span roughly an hour.
    retriage_max_attempts: int = Field(default=20, ge=1)

    # Idempotent complaint submission (`Idempotency-Key` header)
    idempotency_ttl_hours: int = Field(default=24, ge=1, le=24 * 30)

    # Authentication (Google sign-in + httpOnly session cookie)
    google_client_id: str | None = None
    # Emails that get the `admin` role at login. JSON list or comma-separated.
    admin_emails: Annotated[list[str], NoDecode] = []
    # HS256 key for session JWTs. When unset, a random per-process key is
    # generated at startup (see `app.core.security`), so sessions reset on restart.
    session_secret: str | None = None
    session_ttl_hours: int = Field(default=8, ge=1, le=24 * 30)
    session_cookie_name: str = "cv_session"
    cookie_secure: bool = False
    # Demo-only email login without Google. Never enable in a real deployment.
    auth_dev_login: bool = False

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: Any) -> Any:
        return _split_list(value)

    @field_validator("admin_emails", mode="before")
    @classmethod
    def _split_admin_emails(cls, value: Any) -> Any:
        return _split_list(value)

    @field_validator("admin_emails")
    @classmethod
    def _normalize_admin_emails(cls, value: list[str]) -> list[str]:
        return sorted({email.strip().lower() for email in value if email.strip()})

    @field_validator("google_client_id", "session_secret", mode="before")
    @classmethod
    def _blank_is_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value.strip() if isinstance(value, str) else value


def _split_list(value: Any) -> Any:
    """Accept a JSON list or a comma-separated string from the environment."""
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.startswith("["):
            return json.loads(stripped)
        return [item.strip() for item in stripped.split(",") if item.strip()]
    return value


@lru_cache
def get_settings() -> Settings:
    """Cached settings accessor; also usable as a FastAPI dependency."""
    return Settings()


settings: Settings = get_settings()
