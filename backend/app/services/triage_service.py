"""AI triage: one structured Mistral call -> category, department, urgency, summary.

`triage()` never raises. Any failure (no API key, network, timeout, malformed
JSON) returns a safe General/Low fallback so submission always succeeds. The
result's `source` says which one you got (`"ai"` or `"fallback"`), so callers
can schedule a deferred re-triage for fallbacks.
`_call_mistral` is a sync, module-level function so tests can monkeypatch it.
"""

import asyncio
import json
import logging
from typing import Any

from mistralai import Mistral
from pydantic import BaseModel

from app.core.config import settings
from app.domain.enums import TriageSource, Urgency
from app.domain.taxonomy import CATEGORIES, DEFAULT_CATEGORY, department_for

__all__ = ["CATEGORIES", "Triage", "URGENCIES", "triage"]

logger = logging.getLogger(__name__)

URGENCIES: tuple[str, ...] = tuple(u.value for u in Urgency)
_FALLBACK_SUMMARY_LENGTH = 120
_MAX_SUMMARY_LENGTH = 200


class Triage(BaseModel):
    category: str
    department: str
    urgency: Urgency
    summary: str
    source: TriageSource = "ai"


def _fallback(description: str) -> Triage:
    return Triage(
        category=DEFAULT_CATEGORY,
        department=department_for(DEFAULT_CATEGORY),
        urgency=Urgency.LOW,
        summary=description[:_FALLBACK_SUMMARY_LENGTH],
        source="fallback",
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


_client: Mistral | None = None


def _get_client() -> Mistral:
    global _client
    if _client is None:
        _client = Mistral(
            api_key=settings.mistral_api_key,
            timeout_ms=int(settings.triage_timeout_seconds * 1000),
        )
    return _client


def _content_to_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):  # list of content chunks
        return "".join(str(getattr(chunk, "text", "")) for chunk in content)
    raise ValueError("Mistral returned no content")


def _call_mistral(description: str) -> str:
    """Call Mistral and return the raw JSON content string (blocking)."""
    if not settings.mistral_api_key:
        raise RuntimeError("MISTRAL_API_KEY is not configured")
    resp = _get_client().chat.complete(
        model=settings.mistral_model,
        messages=[{"role": "user", "content": _build_prompt(description)}],
        response_format={"type": "json_object"},
    )
    if resp is None or not resp.choices:
        raise ValueError("Mistral returned no choices")
    return _content_to_text(resp.choices[0].message.content)


def _parse(raw: str, description: str) -> Triage:
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("triage response is not a JSON object")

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
    )


async def triage(description: str) -> Triage:
    """Classify a complaint. Never raises; falls back to General/Low."""
    try:
        # Look `_call_mistral` up at call time so monkeypatching works.
        raw = await asyncio.wait_for(
            asyncio.to_thread(_call_mistral, description),
            timeout=settings.triage_timeout_seconds,
        )
        return _parse(raw, description)
    except Exception as exc:
        logger.warning("triage failed, using fallback: %s: %s", type(exc).__name__, exc)
        return _fallback(description)
