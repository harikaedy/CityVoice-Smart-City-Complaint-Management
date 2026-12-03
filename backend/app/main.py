"""FastAPI application factory and process lifespan."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import Settings, get_settings
from app.core.database import mongo
from app.core.device import install_device_cookie_middleware
from app.core.errors import register_exception_handlers
from app.core.logging import setup_logging
from app.core.security import session_secret
from app.outbox.handlers import build_default_registry
from app.outbox.relay import OutboxRelay
from app.schemas.idempotency import IDEMPOTENT_REPLAYED_HEADER

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    await mongo.connect(settings)
    # Detect transaction support and ensure indexes; never fatal (see readiness).
    await mongo.initialize()

    relay: OutboxRelay | None = None
    if settings.outbox_relay_enabled:
        db = mongo.database
        relay = OutboxRelay(db, build_default_registry(db, settings=settings), settings)
        await relay.start()
    app.state.relay = relay

    try:
        yield
    finally:
        if relay is not None:
            await relay.stop()
        await mongo.close()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.log_level)
    # Resolve the session signing key now so a missing SESSION_SECRET is
    # warned about at startup, not on the first sign-in.
    session_secret(settings)

    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="Citizen complaints with AI triage, backed by a transactional outbox.",
        lifespan=lifespan,
    )
    app.state.settings = settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        # Lets cross-origin clients see that a POST was an idempotent replay,
        # and how long to wait after a 429.
        expose_headers=[IDEMPOTENT_REPLAYED_HEADER, "Retry-After"],
    )
    # Anonymous `cv_did` device cookie for per-device rate limits.
    install_device_cookie_middleware(app, settings)
    register_exception_handlers(app)
    app.include_router(api_router)

    @app.get("/health", tags=["health"], summary="Liveness")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
