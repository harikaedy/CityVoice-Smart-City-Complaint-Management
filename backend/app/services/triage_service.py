"""AI triage: category, department, urgency and summary from a provider chain.

Providers are configured as data, not code:

- ``ai_providers.json`` (path: ``AI_PROVIDERS_FILE``) lists them in priority
  order: name, enabled, base URL, model, and ``apiKeyEnv``, the NAME of the
  environment variable that holds the key.
- The keys live in ``.env`` (or the real environment, which wins).
- Both files are re-read automatically when they change, so a provider can be
  added, removed, reordered, disabled or re-keyed without a restart. A broken
  JSON file keeps the last good configuration (and logs an error).

Every provider speaks the OpenAI-compatible ``POST {baseUrl}/chat/completions``
API (Groq, Gemini, Mistral, OpenRouter, ...), so one client serves them all.

Per request, providers are tried in order within one overall budget
(``TRIAGE_TIMEOUT_SECONDS``), each capped at its own ``timeoutSeconds`` (default
``TRIAGE_PROVIDER_TIMEOUT_SECONDS``). The first valid answer wins and is tagged
with the provider's name.

- 401/402/403/404 (bad key, no billing, no access, unknown model) won't fix
  itself, so that provider goes on cooldown (``TRIAGE_PROVIDER_COOLDOWN_SECONDS``)
  and later requests skip it instantly. Any config change clears cooldowns.
- Timeouts, 429, 5xx and malformed output just move on to the next provider.

``triage()`` never raises: if every provider fails it returns a General/Low
fallback (``source="fallback"``) and the caller schedules deferred re-triage.
``_call_provider`` and ``active_providers`` are module-level so tests can
monkeypatch them.
"""

import asyncio
import json
import logging
import os
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
from dotenv import dotenv_values
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from pydantic.alias_generators import to_camel

from app.core.config import settings
from app.domain.enums import TriageSource, Urgency
from app.domain.taxonomy import CATEGORIES, DEFAULT_CATEGORY, department_for

__all__ = [
    "CATEGORIES",
    "ProviderConfig",
    "Triage",
    "URGENCIES",
    "active_providers",
    "reload_providers",
    "reset_provider_cooldowns",
    "triage",
]

logger = logging.getLogger(__name__)

URGENCIES: tuple[str, ...] = tuple(u.value for u in Urgency)
_FALLBACK_SUMMARY_LENGTH = 120
_MAX_SUMMARY_LENGTH = 200
# Don't start a provider call with less than this left in the overall budget.
_MIN_ATTEMPT_SECONDS = 0.25
# HTTP statuses that mean "this provider can't serve us until someone fixes it".
_PERMANENT_STATUSES = frozenset({401, 402, 403, 404})
_ENV_FILE = ".env"


class Triage(BaseModel):
    category: str
    department: str
    urgency: Urgency
    summary: str
    source: TriageSource = "ai"
    # Which provider produced an AI result (e.g. "groq", "gemini"); None for fallback.
    provider: str | None = None


class ProviderHTTPError(RuntimeError):
    def __init__(self, provider: str, status_code: int, message: str) -> None:
        super().__init__(f"{provider} HTTP {status_code}: {message}")
        self.status_code = status_code


# ------------------------------------------------------ provider config --


class ProviderSpec(BaseModel):
    """One entry of ai_providers.json (camelCase keys)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    name: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9][a-z0-9_-]*$")
    enabled: bool = True
    base_url: str = Field(min_length=8)
    model: str = Field(min_length=1)
    api_key_env: str = Field(pattern=r"^[A-Za-z_][A-Za-z0-9_]*$")
    timeout_seconds: float | None = Field(default=None, gt=0, le=60)
    max_tokens: int = Field(default=1024, ge=16, le=8192)
    # Extra request fields for this provider, e.g. {"reasoning_effort": "low"}.
    extra_body: dict[str, Any] = Field(default_factory=dict)

    @field_validator("base_url")
    @classmethod
    def _http_url(cls, value: str) -> str:
        value = value.strip().rstrip("/")
        if not value.startswith(("https://", "http://")):
            raise ValueError("baseUrl must start with https:// or http://")
        return value


class ProvidersFile(BaseModel):
    model_config = ConfigDict(extra="ignore")

    providers: list[ProviderSpec]

    @field_validator("providers")
    @classmethod
    def _unique_names(cls, value: list[ProviderSpec]) -> list[ProviderSpec]:
        names = [p.name for p in value]
        duplicates = sorted({n for n in names if names.count(n) > 1})
        if duplicates:
            raise ValueError(f"duplicate provider names: {', '.join(duplicates)}")
        return value


# Used when ai_providers.json is missing (keeps a fresh checkout working).
DEFAULT_SPECS: tuple[ProviderSpec, ...] = (
    ProviderSpec(name="groq", base_url="https://api.groq.com/openai/v1",
                 model="openai/gpt-oss-20b", api_key_env="GROQ_API_KEY"),
    ProviderSpec(name="gemini", base_url="https://generativelanguage.googleapis.com/v1beta/openai",
                 model="gemini-flash-lite-latest", api_key_env="GEMINI_API_KEY"),
    ProviderSpec(name="mistral", base_url="https://api.mistral.ai/v1",
                 model="mistral-small-latest", api_key_env="MISTRAL_API_KEY"),
)


@dataclass(frozen=True)
class ProviderConfig:
    """A ready-to-call provider: spec + resolved key."""

    name: str
    base_url: str
    model: str
    api_key: str = field(repr=False)
    timeout_seconds: float | None = None
    max_tokens: int = 1024
    extra_body: dict[str, Any] = field(default_factory=dict)


class _ProviderRegistry:
    """Loads providers from the JSON file + keys from .env/env, and reloads
    whenever either file's modification time changes."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._signature: tuple[Any, ...] | None = None
        self._providers: list[ProviderConfig] = []

    @staticmethod
    def _mtime(path: Path) -> int | None:
        try:
            return path.stat().st_mtime_ns
        except OSError:
            return None

    def _paths(self) -> tuple[Path, Path]:
        return Path(settings.ai_providers_file), Path(_ENV_FILE)

    def active(self) -> list[ProviderConfig]:
        providers_path, env_path = self._paths()
        signature = (str(providers_path), self._mtime(providers_path), self._mtime(env_path))
        if signature != self._signature:
            with self._lock:
                if signature != self._signature:
                    self._reload(providers_path, env_path)
                    self._signature = signature
        return self._providers

    def force_reload(self) -> list[ProviderConfig]:
        with self._lock:
            self._signature = None
        return self.active()

    def _load_specs(self, providers_path: Path) -> list[ProviderSpec] | None:
        """Specs from the file; DEFAULT_SPECS if it's missing; None if it's broken."""
        if not providers_path.exists():
            return list(DEFAULT_SPECS)
        try:
            raw = json.loads(providers_path.read_text(encoding="utf-8"))
            return ProvidersFile.model_validate(raw).providers
        except (OSError, ValueError, ValidationError) as exc:
            logger.error(
                "AI providers file %s is invalid (%s); keeping the previous configuration",
                providers_path,
                str(exc).splitlines()[0][:200],
            )
            return None

    def _reload(self, providers_path: Path, env_path: Path) -> None:
        specs = self._load_specs(providers_path)
        if specs is None:
            if self._signature is None:  # broken on first load: fall back to defaults
                specs = list(DEFAULT_SPECS)
            else:
                return  # keep the last good configuration

        env: dict[str, str] = {}
        if env_path.exists():
            env.update({k: v for k, v in dotenv_values(env_path).items() if v is not None})
        env.update(os.environ)  # real environment variables win, as in Settings

        ready: list[ProviderConfig] = []
        skipped: list[str] = []
        for spec in specs:
            if not spec.enabled:
                skipped.append(f"{spec.name} (disabled)")
                continue
            key = (env.get(spec.api_key_env) or "").strip()
            if not key:
                skipped.append(f"{spec.name} (no {spec.api_key_env})")
                continue
            ready.append(
                ProviderConfig(
                    name=spec.name,
                    base_url=spec.base_url,
                    model=spec.model,
                    api_key=key,
                    timeout_seconds=spec.timeout_seconds,
                    max_tokens=spec.max_tokens,
                    extra_body=dict(spec.extra_body),
                )
            )

        self._providers = ready
        reset_provider_cooldowns()  # a config change may have fixed a provider
        logger.info(
            "AI providers: %s%s",
            " -> ".join(f"{p.name}({p.model})" for p in ready) or "none",
            f"; skipped: {', '.join(skipped)}" if skipped else "",
        )


_registry = _ProviderRegistry()


def active_providers() -> list[ProviderConfig]:
    """Enabled providers that have a key, in priority order (auto-reloading)."""
    return _registry.active()


def reload_providers() -> list[ProviderConfig]:
    """Re-read ai_providers.json and .env now, regardless of modification time."""
    return _registry.force_reload()


# ---------------------------------------------------------------- calling --

_http: httpx.Client | None = None
_http_lock = threading.Lock()


def _client() -> httpx.Client:
    global _http
    if _http is None:
        with _http_lock:
            if _http is None:
                _http = httpx.Client(timeout=settings.triage_provider_timeout_seconds)
    return _http


def _build_prompt(description: str) -> str:
    categories = ", ".join(CATEGORIES.keys())
    return (
        "You are triaging a citizen's public complaint for a city government. "
        "Read the complaint (it may be in any language, including Tamil) and respond "
        "with a JSON object only.\n\n"
        f"Pick the single best category from this fixed list: {categories}.\n"
        "Pick urgency as exactly one of: Critical, High, Low. Base urgency on safety "
        "risk, scale (how many people affected), and duration.\n"
        "Write a one-line English summary (max ~15 words).\n\n"
        'Respond with JSON: {"category": "...", "urgency": "...", "summary": "..."}\n\n'
        f"Complaint:\n{description}"
    )


def _content_to_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):  # list of content parts
        return "".join(
            str(part.get("text", "") if isinstance(part, dict) else getattr(part, "text", ""))
            for part in content
        )
    raise ValueError("provider returned no content")


def _http_error_message(resp: httpx.Response) -> str:
    try:
        body = resp.json()
        if isinstance(body, list) and body:  # Gemini wraps errors in a list
            body = body[0]
        error = body.get("error", {}) if isinstance(body, dict) else {}
        message = error.get("message") if isinstance(error, dict) else str(error)
    except ValueError:
        message = resp.text
    return (message or resp.reason_phrase or "error")[:200]


def _call_provider(provider: ProviderConfig, description: str) -> str:
    """Call one OpenAI-compatible provider; return the raw content (blocking)."""
    body: dict[str, Any] = {
        "model": provider.model,
        "temperature": 0,
        # Reasoning models spend tokens before the JSON; leave room.
        "max_tokens": provider.max_tokens,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "user", "content": _build_prompt(description)}],
    }
    body.update(provider.extra_body)
    resp = _client().post(
        f"{provider.base_url}/chat/completions",
        headers={"Authorization": f"Bearer {provider.api_key}"},
        json=body,
        timeout=provider.timeout_seconds or settings.triage_provider_timeout_seconds,
    )
    if resp.status_code != 200:
        raise ProviderHTTPError(provider.name, resp.status_code, _http_error_message(resp))
    choices = resp.json().get("choices") or []
    if not choices:
        raise ValueError(f"{provider.name} returned no choices")
    return _content_to_text(choices[0].get("message", {}).get("content"))


# ---------------------------------------------------------------- cooldowns --

_cooldown_until: dict[str, float] = {}
_cooldown_lock = threading.Lock()


def _status_of(exc: BaseException) -> int | None:
    status = getattr(exc, "status_code", None)
    return status if isinstance(status, int) else None


def _is_cooling_down(name: str) -> bool:
    until = _cooldown_until.get(name)
    return until is not None and time.monotonic() < until


def _cool_down(name: str, status: int) -> None:
    seconds = settings.triage_provider_cooldown_seconds
    if seconds <= 0:
        return
    with _cooldown_lock:
        _cooldown_until[name] = time.monotonic() + seconds
    logger.warning(
        "AI provider %s disabled for %ds after HTTP %d (check its key, billing or model)",
        name,
        seconds,
        status,
    )


def reset_provider_cooldowns() -> None:
    """Forget all cooldowns (tests, or after a provider's config changed)."""
    with _cooldown_lock:
        _cooldown_until.clear()


# ------------------------------------------------------------------ parsing --

_JSON_OBJECT = re.compile(r"\{.*\}", re.DOTALL)


def _load_json_object(raw: str) -> dict[str, Any]:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        # Some models wrap JSON in prose or ```json fences: take the outermost object.
        match = _JSON_OBJECT.search(raw or "")
        if match is None:
            raise
        data = json.loads(match.group(0))
    if not isinstance(data, dict):
        raise ValueError("triage response is not a JSON object")
    return data


def _parse(raw: str, description: str, *, provider: str | None = None) -> Triage:
    data = _load_json_object(raw)

    category = data.get("category", DEFAULT_CATEGORY)
    if category not in CATEGORIES:
        category = DEFAULT_CATEGORY

    urgency = data.get("urgency", Urgency.LOW.value)
    if urgency not in URGENCIES:
        urgency = Urgency.LOW.value

    summary = str(data.get("summary") or description)[:_MAX_SUMMARY_LENGTH]

    return Triage(
        category=category,
        department=department_for(category),
        urgency=Urgency(urgency),
        summary=summary,
        source="ai",
        provider=provider,
    )


# -------------------------------------------------------------------- chain --


def _fallback(description: str) -> Triage:
    return Triage(
        category=DEFAULT_CATEGORY,
        department=department_for(DEFAULT_CATEGORY),
        urgency=Urgency.LOW,
        summary=description[:_FALLBACK_SUMMARY_LENGTH],
        source="fallback",
        provider=None,
    )


async def triage(description: str) -> Triage:
    """Classify a complaint with the first provider that answers. Never raises."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + settings.triage_timeout_seconds
    failures: list[str] = []

    try:
        providers = active_providers()
    except Exception:  # defensive: config loading must never break submission
        logger.exception("could not load AI providers")
        providers = []

    for provider in providers:
        if _is_cooling_down(provider.name):
            failures.append(f"{provider.name}: cooling down")
            continue
        remaining = deadline - loop.time()
        if remaining < _MIN_ATTEMPT_SECONDS:
            failures.append("time budget exhausted")
            break
        limit = provider.timeout_seconds or settings.triage_provider_timeout_seconds
        try:
            raw = await asyncio.wait_for(
                asyncio.to_thread(_call_provider, provider, description),
                timeout=min(limit, remaining),
            )
            result = _parse(raw, description, provider=provider.name)
        except Exception as exc:
            status = _status_of(exc)
            if status in _PERMANENT_STATUSES:
                _cool_down(provider.name, status)
            failures.append(
                f"{provider.name}: {type(exc).__name__}" + (f" HTTP {status}" if status else "")
            )
            continue

        if failures:
            logger.info("triage served by %s after: %s", provider.name, "; ".join(failures))
        return result

    logger.warning(
        "triage failed on every provider, using fallback: %s",
        "; ".join(failures) or "no AI provider configured",
    )
    return _fallback(description)
