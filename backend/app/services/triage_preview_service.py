"""AI triage preview before submitting (spec §10).

1. An unexpired AI preview of the same description (sha256 of the stripped
   text) is returned as is: no AI call, and it doesn't count against the
   rate limit.
2. Otherwise the caller is rate limited (per device, per user, global ceiling),
   the provider chain runs, and the result is stored with a fresh `previewId`
   for `TRIAGE_PREVIEW_TTL_MINUTES`.

`POST /complaints` later reuses a stored preview by `previewId` only when its
description hash matches (see `ComplaintService`), so a client can never
supply triage results itself.
"""

import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from datetime import timedelta

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.repositories.triage_preview_repository import TriagePreviewRepository
from app.schemas.triage import (
    StoredTriage,
    TriagePreviewDocument,
    TriagePreviewRead,
    description_hash,
)
from app.services.rate_limiter import RateBucket, RateLimiter
from app.services.triage_service import Triage, triage

logger = logging.getLogger(__name__)

TriageFn = Callable[[str], Awaitable[Triage]]


def new_preview_id() -> str:
    return secrets.token_urlsafe(16)


async def timed_triage(triage_fn: TriageFn, description: str) -> tuple[Triage, int]:
    """Run triage and measure how long it took, in milliseconds."""
    started = time.perf_counter()
    result = await triage_fn(description)
    return result, int((time.perf_counter() - started) * 1000)


def stored_triage(result: Triage, latency_ms: int | None) -> StoredTriage:
    return StoredTriage(
        category=result.category,
        department=result.department,
        urgency=result.urgency,
        summary=result.summary,
        source=result.source,
        provider=result.provider,
        latency_ms=latency_ms,
    )


class TriagePreviewService:
    def __init__(
        self,
        *,
        previews: TriagePreviewRepository,
        limiter: RateLimiter,
        settings: Settings,
        triage_fn: TriageFn = triage,
        clock: Clock = utcnow,
    ) -> None:
        self._previews = previews
        self._limiter = limiter
        self._ttl = timedelta(minutes=settings.triage_preview_ttl_minutes)
        self._triage = triage_fn
        self._clock = clock

    async def preview(
        self, description: str, *, device_id: str, user_id: str | None
    ) -> TriagePreviewRead:
        digest = description_hash(description)
        now = self._clock()
        cached = await self._previews.find_recent_by_hash(digest, since=now - self._ttl)
        if cached is not None:
            logger.info("triage preview reused preview_id=%s", cached.preview_id)
            return cached.to_read()

        await self._limiter.hit(RateBucket.PREVIEW, device_id=device_id, user_id=user_id)

        result, latency_ms = await timed_triage(self._triage, description)
        document = TriagePreviewDocument(
            preview_id=new_preview_id(),
            description_hash=digest,
            triage=stored_triage(result, latency_ms),
            created_at=self._clock(),
        )
        await self._previews.insert(document)
        logger.info(
            "triage preview created preview_id=%s source=%s provider=%s latency_ms=%d",
            document.preview_id,
            result.source,
            result.provider,
            latency_ms,
        )
        return document.to_read()
