"""Fixed-window rate limiting for endpoints that work without sign-in.

Counters are kept in MongoDB (`RateLimitRepository`) so limits hold across
API processes. Each request is counted:

* per **device** (`cv_did` cookie), and per **user** as well when signed in;
* then against a **global** ceiling that protects the free AI / geocoding
  quotas even if a client keeps clearing its cookies.

A request refused at any level is not counted: its increments are rolled
back, so hammering past a per-minute limit doesn't also burn the daily
allowance, and a device that is already blocked can't drain the global quota.
"""

import math
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

from app.core.clock import Clock, utcnow
from app.core.config import Settings
from app.core.errors import RateLimitedError
from app.repositories.rate_limit_repository import RateLimitRepository

MINUTE = 60
DAY = 86400


class RateBucket(StrEnum):
    PREVIEW = "preview"
    GEO = "geo"
    UPLOAD = "upload"


@dataclass(frozen=True)
class WindowLimit:
    limit: int
    window_seconds: int


@dataclass(frozen=True)
class RatePolicy:
    # Applied separately to the device and (when signed in) to the user.
    per_client: tuple[WindowLimit, ...]
    # Shared by everyone.
    global_limits: tuple[WindowLimit, ...] = ()
    # False counts only the user (signed-in-only endpoints such as uploads).
    by_device: bool = True


def policies_from_settings(settings: Settings) -> dict[RateBucket, RatePolicy]:
    return {
        RateBucket.PREVIEW: RatePolicy(
            per_client=(
                WindowLimit(settings.rate_limit_preview_per_minute, MINUTE),
                WindowLimit(settings.rate_limit_preview_per_day, DAY),
            ),
            global_limits=(WindowLimit(settings.rate_limit_preview_global_per_day, DAY),),
        ),
        RateBucket.GEO: RatePolicy(
            per_client=(
                WindowLimit(settings.rate_limit_geo_per_minute, MINUTE),
                WindowLimit(settings.rate_limit_geo_per_day, DAY),
            ),
            global_limits=(WindowLimit(settings.rate_limit_geo_global_per_day, DAY),),
        ),
        RateBucket.UPLOAD: RatePolicy(
            per_client=(WindowLimit(settings.rate_limit_upload_per_day, DAY),),
            by_device=False,
        ),
    }


@dataclass(frozen=True)
class _Counter:
    key: str
    limit: int
    window_end: datetime


class RateLimiter:
    def __init__(
        self,
        repository: RateLimitRepository,
        policies: dict[RateBucket, RatePolicy],
        *,
        enabled: bool = True,
        clock: Clock = utcnow,
    ) -> None:
        self._repository = repository
        self._policies = policies
        self._enabled = enabled
        self._clock = clock

    @classmethod
    def from_settings(
        cls, repository: RateLimitRepository, settings: Settings, *, clock: Clock = utcnow
    ) -> "RateLimiter":
        return cls(
            repository,
            policies_from_settings(settings),
            enabled=settings.rate_limit_enabled,
            clock=clock,
        )

    async def hit(self, bucket: RateBucket, *, device_id: str, user_id: str | None = None) -> None:
        """Count one request, or raise `RateLimitedError` (429 + Retry-After)."""
        if not self._enabled:
            return
        policy = self._policies[bucket]
        now = self._clock()
        clients: list[tuple[str, str]] = [("device", device_id)] if policy.by_device else []
        if user_id:
            clients.append(("user", user_id))
        scoped = [
            self._counter(bucket, scope, ident, limit, now)
            for scope, ident in clients
            for limit in policy.per_client
        ]
        shared = [self._counter(bucket, "global", "all", limit, now) for limit in policy.global_limits]

        taken = await self._take(scoped, now)
        try:
            await self._take(shared, now)
        except RateLimitedError:
            await self._release(taken)
            raise

    @staticmethod
    def _counter(
        bucket: RateBucket, scope: str, ident: str, limit: WindowLimit, now: datetime
    ) -> _Counter:
        window = limit.window_seconds
        index = int(now.timestamp()) // window
        window_end = datetime.fromtimestamp((index + 1) * window, tz=UTC)
        return _Counter(
            key=f"{bucket}:{scope}:{ident}:{window}:{index}",
            limit=limit.limit,
            window_end=window_end,
        )

    async def _take(self, counters: list[_Counter], now: datetime) -> list[_Counter]:
        """Increment every counter; if any is over its limit, roll all back and raise."""
        taken: list[_Counter] = []
        exceeded: list[_Counter] = []
        for counter in counters:
            count = await self._repository.increment(counter.key, counter.window_end)
            taken.append(counter)
            if count > counter.limit:
                exceeded.append(counter)
        if exceeded:
            await self._release(taken)
            retry_after = max(
                math.ceil((counter.window_end - now).total_seconds()) for counter in exceeded
            )
            raise RateLimitedError(
                f"Too many requests; try again in {max(1, retry_after)} seconds",
                retry_after_seconds=retry_after,
            )
        return taken

    async def _release(self, counters: list[_Counter]) -> None:
        for counter in counters:
            await self._repository.increment(counter.key, counter.window_end, by=-1)
