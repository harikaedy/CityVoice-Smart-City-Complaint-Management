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

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                return json.loads(stripped)
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    """Cached settings accessor; also usable as a FastAPI dependency."""
    return Settings()


settings: Settings = get_settings()
