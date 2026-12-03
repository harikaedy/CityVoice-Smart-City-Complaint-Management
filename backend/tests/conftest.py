"""Shared test setup: tests never reach real AI providers.

A developer's backend/.env may hold real Mistral/Groq keys; without this, a test
that simulates "Mistral is down" would silently call Groq over the network.
Every provider is stubbed as "not configured" by default; a test enables the
one it needs by monkeypatching `_call_mistral` / `_call_groq` itself.
"""

import pytest

from app.services import triage_service


def _not_configured(name: str):
    def call(description: str) -> str:
        raise triage_service.ProviderNotConfiguredError(f"{name} disabled in tests")

    return call


@pytest.fixture(autouse=True)
def _isolate_ai_providers(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(triage_service, "_call_mistral", _not_configured("mistral"))
    monkeypatch.setattr(triage_service, "_call_groq", _not_configured("groq"))
    triage_service.reset_provider_cooldowns()
    yield
    triage_service.reset_provider_cooldowns()
