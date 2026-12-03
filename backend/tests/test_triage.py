import json

from app.services import triage_service as triage_mod
from app.services.triage_service import CATEGORIES, triage


async def test_triage_parses_valid_json(monkeypatch):
    payload = json.dumps(
        {
            "category": "Sanitation & Waste",
            "department": "ignored-by-us",
            "urgency": "Critical",
            "summary": "Sewage overflow near school",
        }
    )
    monkeypatch.setattr(triage_mod, "_call_provider", lambda provider, desc: payload)

    result = await triage("sewage overflowing near the school for 3 days")

    assert result.category == "Sanitation & Waste"
    assert result.department == CATEGORIES["Sanitation & Waste"]
    assert result.urgency in ("Critical", "High", "Low")
    assert result.urgency == "Critical"
    assert result.summary == "Sewage overflow near school"


async def test_triage_unknown_category_coerced(monkeypatch):
    payload = json.dumps({"category": "Aliens", "urgency": "High", "summary": "x"})
    monkeypatch.setattr(triage_mod, "_call_provider", lambda provider, desc: payload)

    result = await triage("something weird")

    assert result.category == "General"
    assert result.department == CATEGORIES["General"]


async def test_triage_malformed_response_falls_back(monkeypatch):
    def boom(provider, desc):
        raise RuntimeError("API down")

    monkeypatch.setattr(triage_mod, "_call_provider", boom)
    desc = "x" * 300

    result = await triage(desc)

    assert result.category == "General"
    assert result.urgency == "Low"
    assert result.summary == desc[:120]
