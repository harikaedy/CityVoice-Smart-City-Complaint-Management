"""The caller's in-app notifications. Creation happens in the outbox
`NotificationHandler`; this service only reads and marks them read."""

from app.core.clock import Clock, utcnow
from app.core.errors import NotFoundError
from app.repositories.notification_repository import NotificationRepository
from app.schemas.notification import NotificationList, UnreadCountRead
from app.schemas.user import CurrentUser


class NotificationService:
    def __init__(self, notifications: NotificationRepository, clock: Clock = utcnow) -> None:
        self._notifications = notifications
        self._clock = clock

    async def list(self, user: CurrentUser, limit: int) -> NotificationList:
        return NotificationList(items=await self._notifications.list_for_user(user.id, limit))

    async def unread_count(self, user: CurrentUser) -> UnreadCountRead:
        return UnreadCountRead(count=await self._notifications.count_unread(user.id))

    async def mark_read(self, user: CurrentUser, notification_id: str) -> None:
        if not await self._notifications.mark_read(user.id, notification_id, self._clock()):
            raise NotFoundError("Notification not found")

    async def mark_all_read(self, user: CurrentUser) -> None:
        await self._notifications.mark_all_read(user.id, self._clock())
