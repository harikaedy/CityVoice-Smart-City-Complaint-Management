"""Email senders: `log` (default, writes nothing sensitive) and `resend`."""

import logging

import httpx

from app.core.config import Settings
from app.services.email.base import EmailDeliveryError, EmailMessage, EmailSender, mask_email

logger = logging.getLogger(__name__)

RESEND_EMAILS_URL = "https://api.resend.com/emails"


class LogEmailSender:
    """Logs the subject and a masked recipient. The body is never logged."""

    async def send(self, message: EmailMessage) -> None:
        logger.info(
            "status email (log provider) to=%s subject=%s",
            mask_email(message.to),
            message.subject,
        )


class ResendEmailSender:
    def __init__(
        self,
        *,
        api_key: str,
        sender: str,
        timeout_seconds: float,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._from = sender
        self._timeout = httpx.Timeout(timeout_seconds)
        self._transport = transport  # tests inject httpx.MockTransport

    async def send(self, message: EmailMessage) -> None:
        headers = {"Authorization": f"Bearer {self._api_key}"}
        if message.idempotency_key is not None:
            headers["Idempotency-Key"] = message.idempotency_key
        body = {
            "from": self._from,
            "to": [message.to],
            "subject": message.subject,
            "html": message.html,
            "text": message.text,
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                response = await client.post(RESEND_EMAILS_URL, json=body, headers=headers)
        except httpx.HTTPError as exc:
            raise EmailDeliveryError(f"Resend request failed: {type(exc).__name__}") from None
        if not 200 <= response.status_code < 300:
            raise EmailDeliveryError(f"Resend responded with HTTP {response.status_code}")


def build_email_sender(settings: Settings) -> EmailSender:
    if settings.email_provider == "resend":
        if settings.resend_api_key is None:  # also refused at startup by Settings
            raise RuntimeError("EMAIL_PROVIDER=resend requires RESEND_API_KEY")
        return ResendEmailSender(
            api_key=settings.resend_api_key.get_secret_value(),
            sender=settings.email_from,
            timeout_seconds=settings.email_timeout_seconds,
        )
    return LogEmailSender()
