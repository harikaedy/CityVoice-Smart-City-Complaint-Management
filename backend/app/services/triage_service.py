"""AI triage: category, department, urgency and summary from a provider chain.

Providers are tried in `TRIAGE_PROVIDERS` order (default: mistral, then groq)
within one overall budget (`TRIAGE_TIMEOUT_SECONDS`), each capped at
`TRIAGE_PROVIDER_TIMEOUT_SECONDS`. The first valid answer wins and is tagged
with the provider that produced it.

Error handling per provider:
- 401/402/403/404 (bad key, no billing, no access, unknown model) won't fix
  itself, so the provider goes on cooldown for `TRIAGE_PROVIDER_COOLDOWN_SECONDS`
  and later requests skip it instantly.
- Timeouts, 429, 5xx and malformed output just move on to the next provider.
- A provider with no API key configured is skipped silently.

`triage()` never raises: if every provider fails it returns a General/Low
fallback (`source="fallback"`) and the caller schedules deferred re-triage.
`_call_mistral` / `_call_groq` are sync, module-level functions so tests can
monkeypatch them.
"""

import asyncio
import json
import logging
import re
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx
from mistralai import Mistral
from pydantic import BaseModel

from app.core.config import settings
from app.domain.enums import TriageSource, Urgency
from app.domain.taxonomy import CATEGORIES, DEFAULT_CATEGORY, department_for

__all__ = [
    "CATEGORIES",
    "Triage",
    "URGENCIES",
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


class Triage(BaseModel):
    category: str
    department: str
    urgency: Urgency
    summary: str
    source: TriageSource = "ai"
    # Which provider produced an AI result (e.g. "mistral", "groq"); None for fallback.
    provider: str | None = None


class ProviderNotConfiguredError(RuntimeError):
    """The provider has no API key; it is skipped without a cooldown."""


class ProviderHTTPError(RuntimeError):
    def __init__(self, provider: str, status_code: int, message: str) -> None:
        super().__init__(f"{provider} HTTP {status_code}: {message}")
        self.status_code = status_code


def _fallback(description: str) -> Triage:
    return Triage(
        category=DEFAULT_CATEGORY,
        department=department_for(DEFAULT_CATEGORY),
        urgency=Urgency.LOW,
        summary=description[:_FALLBACK_SUMMARY_LENGTH],
        source="fallback",
        provider=None,
    )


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
    if isinstance(content, list):  # list of content chunks
        return "".join(
            str(chunk.get("text", "") if isinstance(chunk, dict) else getattr(chunk, "text", ""))
            for chunk in content
        )
    raise ValueError("provider returned no content")


# ---------------------------------------------------------------- providers --

_mistral_client: Mistral | None = None


def _get_mistral() -> Mistral:
    global _mistral_client
    if _mistral_client is None:
        _mistral_client = Mistral(
            api_key=settings.mistral_api_key,
            timeout_ms=int(settings.triage_provider_timeout_seconds * 1000),
        )
    return _mistral_client


def _call_mistral(description: str) -> str:
    """Call Mistral and return the raw JSON content string (blocking)."""
    if not settings.mistral_api_key:
        raise ProviderNotConfiguredError("MISTRAL_API_KEY is not configured")
    resp = _get_mistral().chat.complete(
        model=settings.mistral_model,
        messages=[{"role": "user", "content": _build_prompt(description)}],
        response_format={"type": "json_object"},
    )
    if resp is None or not resp.choices:
        raise ValueError("Mistral returned no choices")
    return _content_to_text(resp.choices[0].message.content)


_groq_http: httpx.Client | None = None
_groq_lock = threading.Lock()


def _get_groq() -> httpx.Client:
    global _groq_http
    if _groq_http is None:
        with _groq_lock:
            if _groq_http is None:
                _groq_http = httpx.Client(
                    base_url=settings.groq_base_url,
                    timeout=settings.triage_provider_timeout_seconds,
                    headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                )
    return _groq_http


def _http_error_message(resp: httpx.Response) -> str:
    try:
        error = resp.json().get("error", {})
        message = error.get("message") if isinstance(error, dict) else str(error)
    except ValueError:
        message = resp.text
    return (message or resp.reason_phrase or "error")[:200]


def _call_groq(description: str) -> str:
    """Call Groq's OpenAI-compatible chat API and return the raw JSON content (blocking)."""
    if not settings.groq_api_key:
        raise ProviderNotConfiguredError("GROQ_API_KEY is not configured")
    resp = _get_groq().post(
        "/chat/completions",
        json={
            "model": settings.groq_model,
            "temperature": 0,
            # Reasoning models (gpt-oss) spend tokens before the JSON; leave room.
            "max_tokens": 1024,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": _build_prompt(description)}],
        },
    )
    if resp.status_code != 200:
        raise ProviderHTTPError("groq", resp.status_code, _http_error_message(resp))
    choices = resp.json().get("choices") or []
    if not choices:
        raise ValueError("Groq returned no choices")
    return _content_to_text(choices[0].get("message", {}).get("content"))


def _provider_calls() -> dict[str, Callable[[str], str]]:
    # Resolved at call time so monkeypatching `_call_mistral` / `_call_groq` works.
    return {"mistral": _call_mistral, "groq": _call_groq}


# ---------------------------------------------------------------- cooldowns --

_cooldown_until: dict[str, float] = {}
_cooldown_lock = threading.Lock()


def _status_of(exc: BaseException) -> int | None:
    status = getattr(exc, "status_code", None)  # ProviderHTTPError, mistralai SDKError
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
        "triage provider %s disabled for %ds after HTTP %d (check its key/billing/model)",
        name,
        seconds,
        status,
    )


def reset_provider_cooldowns() -> None:
    """Forget all cooldowns (tests, or after fixing a provider's config)."""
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


async def triage(description: str) -> Triage:
    """Classify a complaint with the first provider that answers. Never raises."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + settings.triage_timeout_seconds
    calls = _provider_calls()
    failures: list[str] = []

    for name in settings.triage_providers:
        call = calls.get(name)
        if call is None:
            failures.append(f"{name}: unknown provider")
            continue
        if _is_cooling_down(name):
            failures.append(f"{name}: cooling down")
            continue
        remaining = deadline - loop.time()
        if remaining < _MIN_ATTEMPT_SECONDS:
            failures.append("time budget exhausted")
            break
        try:
            raw = await asyncio.wait_for(
                asyncio.to_thread(call, description),
                timeout=min(settings.triage_provider_timeout_seconds, remaining),
            )
            result = _parse(raw, description, provider=name)
        except ProviderNotConfiguredError:
            continue
        except Exception as exc:
            status = _status_of(exc)
            if status in _PERMANENT_STATUSES:
                _cool_down(name, status)
            failures.append(
                f"{name}: {type(exc).__name__}" + (f" HTTP {status}" if status else "")
            )
            continue

        if failures:
            logger.info("triage served by %s after: %s", name, "; ".join(failures))
        return result

    logger.warning(
        "triage failed on every provider, using fallback: %s",
        "; ".join(failures) or "no provider configured",
    )
    return _fallback(description)
