"""Shared test setup: tests never reach the network.

A developer's backend/.env may hold real Groq/Gemini/Mistral keys, and
ai_providers.json lists real endpoints. Without this, a test that simulates
"the AI is down" could silently call a real provider over the network.

Every test sees exactly one fake provider ("test"), and calling it fails
unless the test monkeypatches `_call_provider` with the behaviour it wants
(the `ai` fixture does that with a controllable fake).

API tests run the real app (routes, services, repositories, middleware) on
an in-memory mongomock database with the real `ensure_indexes`. Nominatim and
Google short-link fetches are replaced by fakes through dependency overrides.
"""

from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
from mongomock_motor import AsyncMongoMockClient

from app.api.deps import get_geocoder, get_image_store, get_mongo, get_redirect_fetch
from app.core.config import Settings, get_settings
from app.core.database import MongoManager, ensure_indexes
from app.main import create_app
from app.services import triage_service
from app.services.stats_service import public_stats_cache
from tests.helpers import ADMIN_EMAIL, FakeAI, FakeGeocoder, FakeImageStore, FakeRedirects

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


@pytest.fixture
def ai(monkeypatch: pytest.MonkeyPatch) -> FakeAI:
    fake = FakeAI()
    monkeypatch.setattr(triage_service, "_call_provider", fake)
    return fake


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        auth_dev_login=True,
        admin_emails=[ADMIN_EMAIL],
        session_secret="test-secret-" + "x" * 40,
        outbox_relay_enabled=False,
        mongo_use_transactions=False,
        nominatim_min_interval_seconds=0,
    )


@pytest.fixture
def mongo_client() -> AsyncMongoMockClient:
    return AsyncMongoMockClient(tz_aware=True)


@pytest.fixture
async def db(mongo_client: AsyncMongoMockClient, settings: Settings) -> Any:
    database = mongo_client["cityvoice_test"]
    await ensure_indexes(database, settings)
    return database


@pytest.fixture
def geocoder() -> FakeGeocoder:
    return FakeGeocoder()


@pytest.fixture
def redirects() -> FakeRedirects:
    return FakeRedirects()


@pytest.fixture
def image_store() -> FakeImageStore:
    return FakeImageStore()


@pytest.fixture
def app(
    settings: Settings,
    mongo_client: AsyncMongoMockClient,
    db: Any,
    geocoder: FakeGeocoder,
    redirects: FakeRedirects,
    image_store: FakeImageStore,
):
    application = create_app(settings)
    manager = MongoManager()
    manager._client = mongo_client
    manager._db = db
    manager._settings = settings
    manager._initialized = True  # transactions unsupported -> degraded unit of work
    application.dependency_overrides[get_mongo] = lambda: manager
    application.dependency_overrides[get_settings] = lambda: settings
    application.dependency_overrides[get_geocoder] = lambda: geocoder
    application.dependency_overrides[get_redirect_fetch] = lambda: redirects.fetch
    application.dependency_overrides[get_image_store] = lambda: image_store
    public_stats_cache.clear()
    yield application
    public_stats_cache.clear()


@pytest.fixture
async def make_client(app) -> AsyncIterator[Callable[[], httpx.AsyncClient]]:
    """New HTTP clients against the app (each has its own cookie jar = device)."""
    clients: list[httpx.AsyncClient] = []

    def _make() -> httpx.AsyncClient:
        client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        )
        clients.append(client)
        return client

    yield _make
    for client in clients:
        await client.aclose()


@pytest.fixture
def client(make_client) -> httpx.AsyncClient:
    return make_client()
