"""The email seam: what a message is, and the protocol every sender implements."""

from dataclasses import dataclass
from typing import Protocol


class EmailDeliveryError(Exception):
    """A send did not succeed. The message never contains the recipient, the
    body or the provider's response text (the outbox stores this string)."""


@dataclass(frozen=True)
class EmailMessage:
    to: str
    subject: str
    html: str
    text: str
    # Sent to providers that de-duplicate retries (Resend `Idempotency-Key`).
    idempotency_key: str | None = None


class EmailSender(Protocol):
    async def send(self, message: EmailMessage) -> None: ...


def mask_email(address: str) -> str:
    """`person@gmail.com` -> `p***@gmail.com`. Logs use this, never the full address."""
    local, _, domain = address.partition("@")
    if not domain:
        return "***"
    return f"{local[:1]}***@{domain}"
