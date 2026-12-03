"""Application settings, loaded from environment variables and `.env`."""

import json
from functools import lru_cache
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# Shared HS256 key length floor for production (48 random url-safe bytes ≈ 64 chars).
MIN_PRODUCTION_SESSION_SECRET_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CityVoice API"
    log_level: str = "INFO"
    # "production" turns unsafe configuration into a startup error instead of
    # a warning (see `_production_guards`). Development stays forgiving.
    environment: Literal["development", "production"] = "development"

    # MongoDB
    mongodb_uri: str = "mongodb://localhost:27017"
    db_name: str = "cityvoice"
    mongo_server_selection_timeout_ms: int = Field(default=5000, ge=100)
    mongo_use_transactions: bool = True

    # AI triage provider chain: tried in this order until one returns a valid
    # result, all within `triage_timeout_seconds` (the total budget per call).
    # JSON list or comma-separated in the env, e.g. TRIAGE_PROVIDERS=mistral,groq
    triage_providers: Annotated[list[str], NoDecode] = ["mistral", "groq"]
    triage_timeout_seconds: float = Field(default=8.0, gt=0)
    # Cap for a single provider, so a hung provider leaves time for the next one.
    triage_provider_timeout_seconds: float = Field(default=5.0, gt=0)
    # After a permanent error (401/402/403/404: bad key, no billing, no access,
    # unknown model) the provider is skipped for this long. 0 disables.
    triage_provider_cooldown_seconds: int = Field(default=600, ge=0)

    # Mistral (primary)
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"

    # Groq (fallback; OpenAI-compatible API, free developer plan, no card)
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"
    groq_base_url: str = "https://api.groq.com/openai/v1"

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
    # HS256 key for session JWTs. Required in production, and every API instance
    # must share it. In development, when unset, a random per-process key is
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

    @field_validator("triage_providers", mode="before")
    @classmethod
    def _split_triage_providers(cls, value: Any) -> Any:
        return _split_list(value)

    @field_validator("triage_providers")
    @classmethod
    def _normalize_triage_providers(cls, value: list[str]) -> list[str]:
        seen: list[str] = []
        for name in (item.strip().lower() for item in value):
            if name and name not in seen:
                seen.append(name)
        return seen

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

    @field_validator("environment", mode="before")
    @classmethod
    def _normalize_environment(cls, value: Any) -> Any:
        return value.strip().lower() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        """Fail fast on configuration that is only tolerable in development.

        A missing SESSION_SECRET makes each process invent its own key, so with
        more than one API instance users are randomly signed out (fault F11 in
        docs/fault-tolerance.md). Dev-login lets anyone sign in as any email.
        """
        if self.environment != "production":
            return self
        problems: list[str] = []
        if not self.session_secret:
            problems.append("SESSION_SECRET must be set and shared by every API instance")
        elif len(self.session_secret) < MIN_PRODUCTION_SESSION_SECRET_LENGTH:
            problems.append(
                f"SESSION_SECRET must be at least {MIN_PRODUCTION_SESSION_SECRET_LENGTH} characters"
            )
        if self.auth_dev_login:
            problems.append("AUTH_DEV_LOGIN must be false")
        if problems:
            raise ValueError("Refusing to start with ENVIRONMENT=production: " + "; ".join(problems))
        return self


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
