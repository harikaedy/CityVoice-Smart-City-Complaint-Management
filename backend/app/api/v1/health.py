"""Readiness probe. Liveness (`GET /health`) lives at the root in `main.py`."""

from fastapi import APIRouter
from pydantic import BaseModel
from pymongo.errors import PyMongoError

from app.api.deps import MongoDep
from app.core.errors import ServiceUnavailableError
from app.schemas.common import ErrorResponse

router = APIRouter(prefix="/health", tags=["health"])


class ReadinessRead(BaseModel):
    status: str
    database: str
    transactions: bool


@router.get(
    "/ready",
    response_model=ReadinessRead,
    responses={503: {"model": ErrorResponse, "description": "Database unreachable"}},
    summary="Readiness: pings MongoDB",
)
async def readiness(manager: MongoDep) -> ReadinessRead:
    try:
        await manager.ping()
    except (PyMongoError, RuntimeError) as exc:
        raise ServiceUnavailableError(
            f"Database unavailable: {type(exc).__name__}", code="DATABASE_UNAVAILABLE"
        ) from exc
    # Finish startup work (index creation, capability detection) if the DB
    # was down when the process booted.
    await manager.initialize()
    return ReadinessRead(
        status="ready", database="ok", transactions=manager.transactions_supported
    )
