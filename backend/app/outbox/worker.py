"""Standalone outbox relay process.

    python -m app.outbox.worker

For horizontal scaling run the API with `OUTBOX_RELAY_ENABLED=false` and as
many of these workers as needed; lease-based claiming keeps them from
processing the same event concurrently.
"""

import asyncio
import contextlib
import logging
import signal

from app.core.config import get_settings
from app.core.database import mongo
from app.core.logging import setup_logging
from app.outbox.handlers import build_default_registry
from app.outbox.relay import OutboxRelay

logger = logging.getLogger("app.outbox.worker")


async def run_worker() -> None:
    settings = get_settings()
    setup_logging(settings.log_level)
    await mongo.connect(settings)
    await mongo.initialize()

    db = mongo.database
    relay = OutboxRelay(db, build_default_registry(db, settings=settings), settings)

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        # Not available on Windows; Ctrl+C then cancels the task instead and
        # the `finally` below still shuts down cleanly.
        with contextlib.suppress(NotImplementedError, RuntimeError):
            loop.add_signal_handler(sig, relay.request_stop)

    logger.info("outbox worker running worker_id=%s", relay.worker_id)
    try:
        await relay.run_forever()
    finally:
        await mongo.close()
        logger.info("outbox worker exited worker_id=%s", relay.worker_id)


def main() -> None:
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(run_worker())


if __name__ == "__main__":
    main()
