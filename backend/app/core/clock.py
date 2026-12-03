"""Time source. MongoDB stores datetimes at millisecond precision, so we
truncate here: what the API returns right after a write equals what a later
read returns."""

from collections.abc import Callable
from datetime import UTC, datetime

Clock = Callable[[], datetime]


def utcnow() -> datetime:
    now = datetime.now(UTC)
    return now.replace(microsecond=(now.microsecond // 1000) * 1000)
