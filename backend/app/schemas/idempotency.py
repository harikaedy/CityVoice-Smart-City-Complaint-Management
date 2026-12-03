"""Idempotent submission: the `Idempotency-Key` header and its stored record."""

import hashlib
import json
import re

from pydantic import BaseModel

from app.schemas.common import CamelModel, UtcDatetime

IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"
IDEMPOTENT_REPLAYED_HEADER = "Idempotent-Replayed"

IDEMPOTENCY_KEY_PATTERN = r"^[A-Za-z0-9_-]{8,128}$"
_IDEMPOTENCY_KEY_RE = re.compile(IDEMPOTENCY_KEY_PATTERN)


def is_valid_idempotency_key(value: str) -> bool:
    """8-128 chars of `[A-Za-z0-9_-]` (a UUID with or without dashes fits)."""
    return _IDEMPOTENCY_KEY_RE.fullmatch(value) is not None


def request_hash(body: BaseModel) -> str:
    """sha256 of the canonical JSON of the validated request body.

    Canonical = camelCase keys, sorted, no whitespace. Hashing the validated
    model (not the raw bytes) means formatting-only differences, such as
    surrounding whitespace that validation strips, count as the same request.
    """
    canonical = json.dumps(
        body.model_dump(mode="json", by_alias=True),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class IdempotencyRecord(CamelModel):
    """A document in `idempotency_keys`: unique per `(ownerId, key)`, TTL on `createdAt`."""

    owner_id: str
    key: str
    request_hash: str
    ticket_id: str
    created_at: UtcDatetime
