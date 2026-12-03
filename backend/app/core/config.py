"""Application settings, loaded from environment variables and `.env`."""

import json
from functools import lru_cache
from typing import Annotated, Any, Literal
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator, model_validator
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

    # AI triage providers. The list (order = priority, base URL, model, which env
    # var holds the key) lives in this JSON file; the keys themselves stay in
    # .env. Both files are re-read automatically when they change, so providers
    # can be added, removed, reordered or re-keyed without a restart.
    # See ai_providers.json and docs/backend-architecture.md.
    ai_providers_file: str = "ai_providers.json"
    # Total budget for one triage across all providers.
    triage_timeout_seconds: float = Field(default=8.0, gt=0)
    # Default cap for a single provider, so a hung one leaves time for the next.
    triage_provider_timeout_seconds: float = Field(default=5.0, gt=0)
    # After a permanent error (401/402/403/404: bad key, no billing, no access,
    # unknown model) the provider is skipped for this long. 0 disables.
    triage_provider_cooldown_seconds: int = Field(default=600, ge=0)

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

    # Anonymous device cookie (random, httpOnly, 1 year). Rate limits for
    # endpoints that work without sign-in are counted per device, not per IP:
    # behind the Vite proxy / dev tunnel every request has the same IP.
    device_cookie_name: str = "cv_did"
    device_cookie_max_age_days: int = Field(default=365, ge=1)

    # Rate limits (fixed windows, counters in Mongo `rate_limits`). Each limit
    # applies per device and, when signed in, per user as well; the global
    # ceilings protect the free AI / geocoding quotas even if cookies are cleared.
    rate_limit_enabled: bool = True
    rate_limit_preview_per_minute: int = Field(default=10, ge=1)
    rate_limit_preview_per_day: int = Field(default=100, ge=1)
    rate_limit_preview_global_per_day: int = Field(default=600, ge=1)
    rate_limit_geo_per_minute: int = Field(default=30, ge=1)
    rate_limit_geo_per_day: int = Field(default=300, ge=1)
    rate_limit_geo_global_per_day: int = Field(default=5000, ge=1)

    # AI triage preview (`POST /triage/preview`): how long a preview can be
    # reused, both for an identical description and by `previewId` on submit.
    triage_preview_ttl_minutes: int = Field(default=15, ge=1, le=24 * 60)

    # Reverse geocoding via OpenStreetMap Nominatim (usage policy: <= 1 req/s,
    # an application User-Agent, and caching).
    nominatim_url: str = "https://nominatim.openstreetmap.org/reverse"
    # Place search for the map picker. Nominatim's policy forbids autocomplete,
    # so the UI searches on submit only.
    nominatim_search_url: str = "https://nominatim.openstreetmap.org/search"
    geo_search_max_results: int = Field(default=5, ge=1, le=10)
    nominatim_user_agent: str = "CityVoice/1.0"
    nominatim_min_interval_seconds: float = Field(default=1.0, ge=0)
    nominatim_timeout_seconds: float = Field(default=5.0, gt=0)
    geocode_cache_ttl_days: int = Field(default=30, ge=1)
    # Budget for the best-effort area-name lookup while creating a complaint.
    complaint_geocode_timeout_seconds: float = Field(default=2.0, gt=0)
    # Google Maps short links: redirect hops and total time allowed.
    maps_link_max_redirects: int = Field(default=5, ge=0, le=10)
    maps_link_timeout_seconds: float = Field(default=3.0, gt=0)

    # Notifications (in-app bell) are kept this long.
    notification_ttl_days: int = Field(default=90, ge=1)
    # `GET /stats/public` is cached in memory for this long.
    public_stats_cache_seconds: float = Field(default=60.0, ge=0)

    # Complaint photos (Cloudinary). Uploads are signed server-side; the API
    # secret never reaches the browser. Missing credentials -> 503 MEDIA_NOT_CONFIGURED.
    cloudinary_cloud_name: str | None = None
    cloudinary_api_key: str | None = None
    cloudinary_api_secret: SecretStr | None = None
    cloudinary_folder: str = "cityvoice"
    # Checked against the request body before it is read in full (5 MB).
    upload_max_bytes: int = Field(default=5 * 1024 * 1024, ge=1024, le=20 * 1024 * 1024)
    rate_limit_upload_per_day: int = Field(default=30, ge=1)

    # Status-change email. `log` only logs (subject + masked recipient); `resend`
    # sends through the Resend HTTP API and needs RESEND_API_KEY.
    email_provider: Literal["log", "resend"] = "log"
    resend_api_key: SecretStr | None = None
    email_from: str = "CityVoice <onboarding@resend.dev>"
    email_timeout_seconds: float = Field(default=10.0, gt=0)
    # Base of every link in an email (`{APP_PUBLIC_URL}/mine/{ticket}`). http(s) only.
    app_public_url: str = "http://localhost:5173"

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

    @field_validator(
        "google_client_id",
        "session_secret",
        "cloudinary_cloud_name",
        "cloudinary_api_key",
        "cloudinary_api_secret",
        "resend_api_key",
        mode="before",
    )
    @classmethod
    def _blank_is_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value.strip() if isinstance(value, str) else value

    @field_validator("environment", mode="before")
    @classmethod
    def _normalize_environment(cls, value: Any) -> Any:
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("app_public_url")
    @classmethod
    def _http_public_url(cls, value: str) -> str:
        """Email links are built from this, so only http(s) URLs are allowed."""
        cleaned = value.strip()
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("APP_PUBLIC_URL must be an absolute http:// or https:// URL")
        return cleaned.rstrip("/")

    @model_validator(mode="after")
    def _email_guards(self) -> "Settings":
        """Refuse to start with a sender that cannot send (no API key)."""
        if self.email_provider == "resend" and self.resend_api_key is None:
            raise ValueError("EMAIL_PROVIDER=resend requires RESEND_API_KEY")
        return self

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
