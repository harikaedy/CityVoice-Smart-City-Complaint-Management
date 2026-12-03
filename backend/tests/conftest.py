"""Shared test setup: tests never reach real AI providers.

A developer's backend/.env may hold real Groq/Gemini/Mistral keys, and
ai_providers.json lists real endpoints. Without this, a test that simulates
"the AI is down" could silently call a real provider over the network.

Every test sees exactly one fake provider ("test"), and calling it fails
unless the test monkeypatches `_call_provider` with the behaviour it wants.
"""

import pytest

from app.services import triage_service

FAKE_PROVIDER = triage_service.ProviderConfig(
    name="test",
    base_url="https://ai-provider.invalid/v1",
    model="test-model",
    api_key="test-key",
)


def _network_disabled(provider, description):
    raise RuntimeError("real AI providers are disabled in tests")


@pytest.fixture(autouse=True)
def _isolate_ai_providers(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(triage_service, "active_providers", lambda: [FAKE_PROVIDER])
    monkeypatch.setattr(triage_service, "_call_provider", _network_disabled)
    triage_service.reset_provider_cooldowns()
    yield
    triage_service.reset_provider_cooldowns()
