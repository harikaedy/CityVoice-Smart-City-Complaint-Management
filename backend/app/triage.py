import asyncio
import json
from typing import Literal

from mistralai import Mistral
from pydantic import BaseModel

from .config import settings

# Fixed civic taxonomy: category -> owning department. The AI only picks a
# category; the department is derived from this map so routing is always
# consistent and demo-safe.
CATEGORIES: dict[str, str] = {
    "Water Supply": "Water Board",
    "Roads & Potholes": "Roads & Highways Department",
    "Electricity": "Electricity Board",
    "Sanitation & Waste": "Public Health Department",
    "Street Lighting": "Municipal Lighting Department",
    "Drainage & Sewage": "Public Health Department",
    "Public Health": "Public Health Department",
    "Parks & Public Spaces": "Parks Department",
    "Noise & Nuisance": "Enforcement Department",
    "General": "General Administration",
}

URGENCIES: tuple[str, ...] = ("Critical", "High", "Low")

_MODEL = "mistral-small-latest"


class Triage(BaseModel):
    category: str
    department: str
    urgency: Literal["Critical", "High", "Low"]
    summary: str


def _fallback(description: str) -> Triage:
    return Triage(
        category="General",
        department=CATEGORIES["General"],
        urgency="Low",
        summary=description[:120],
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
        _client = Mistral(api_key=settings.mistral_api_key)
    return _client


def _call_mistral(description: str) -> str:
    """Call Mistral and return the raw JSON content string. Isolated so tests
    can monkeypatch it."""
    resp = _get_client().chat.complete(
        model=_MODEL,
        messages=[{"role": "user", "content": _build_prompt(description)}],
        response_format={"type": "json_object"},
    )
    return resp.choices[0].message.content


async def triage(description: str) -> Triage:
    """Classify a complaint into category/department/urgency via Mistral.

    Never raises: on any error (network, timeout, malformed JSON) it returns a
    safe fallback so complaint submission can always succeed.
    """
    try:
        raw = await asyncio.to_thread(_call_mistral, description)
        data = json.loads(raw)

        category = data.get("category", "General")
        if category not in CATEGORIES:
            category = "General"

        urgency = data.get("urgency", "Low")
        if urgency not in URGENCIES:
            urgency = "Low"

        summary = (data.get("summary") or description)[:200]

        return Triage(
            category=category,
            department=CATEGORIES[category],
            urgency=urgency,
            summary=summary,
        )
    except Exception:
        return _fallback(description)
