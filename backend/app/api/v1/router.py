"""Version 1 of the public API."""

from fastapi import APIRouter

from app.api.v1 import (
    auth,
    complaints,
    geo,
    health,
    media,
    me,
    notifications,
    public,
    share,
    stats,
    triage,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(complaints.router)
api_router.include_router(public.router)
api_router.include_router(media.router)
api_router.include_router(share.router)
api_router.include_router(triage.router)
api_router.include_router(geo.router)
api_router.include_router(notifications.router)
api_router.include_router(stats.router)
api_router.include_router(health.router)
