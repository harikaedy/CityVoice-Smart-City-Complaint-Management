"""Version 1 of the public API."""

from fastapi import APIRouter

from app.api.v1 import complaints, health, stats

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(complaints.router)
api_router.include_router(stats.router)
api_router.include_router(health.router)
