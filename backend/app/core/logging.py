"""Process-wide logging configuration."""

import logging
import logging.config

_FORMAT = "%(asctime)s %(levelname)-7s %(name)s | %(message)s"


def setup_logging(level: str = "INFO") -> None:
    """Configure the root logger once. Safe to call repeatedly."""
    resolved = level.upper()
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {"default": {"format": _FORMAT}},
            "handlers": {
                "console": {
                    "class": "logging.StreamHandler",
                    "formatter": "default",
                }
            },
            "root": {"level": resolved, "handlers": ["console"]},
            "loggers": {
                # The driver is chatty at DEBUG; keep it at WARNING unless asked.
                "pymongo": {"level": "WARNING"},
                "httpx": {"level": "WARNING"},
            },
        }
    )
