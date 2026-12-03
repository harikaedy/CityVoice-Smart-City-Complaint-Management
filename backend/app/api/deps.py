"""Dependency-injection providers. Tests override these via
`app.dependency_overrides[...]`."""

from typing import Annotated

from fastapi import Depends
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.core.config import Settings, get_settings
from app.core.database import MongoManager, mongo
from app.outbox.unit_of_work import MongoUnitOfWork, UnitOfWork
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.counter_repository import CounterRepository
from app.repositories.outbox_repository import OutboxRepository
from app.services.complaint_service import ComplaintService
from app.services.stats_service import StatsService

SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_mongo() -> MongoManager:
    return mongo


MongoDep = Annotated[MongoManager, Depends(get_mongo)]


def get_db(manager: MongoDep) -> AsyncIOMotorDatabase:
    return manager.database


DbDep = Annotated[AsyncIOMotorDatabase, Depends(get_db)]


def get_uow(manager: MongoDep, settings: SettingsDep) -> UnitOfWork:
    return MongoUnitOfWork(
        manager.client,
        transactions_enabled=settings.mongo_use_transactions and manager.transactions_supported,
    )


UowDep = Annotated[UnitOfWork, Depends(get_uow)]


def get_complaint_service(db: DbDep, uow: UowDep, settings: SettingsDep) -> ComplaintService:
    return ComplaintService(
        complaints=ComplaintRepository(db),
        outbox=OutboxRepository(db),
        counters=CounterRepository(db),
        uow=uow,
        settings=settings,
    )


def get_stats_service(db: DbDep) -> StatsService:
    return StatsService(ComplaintRepository(db))


ComplaintServiceDep = Annotated[ComplaintService, Depends(get_complaint_service)]
StatsServiceDep = Annotated[StatsService, Depends(get_stats_service)]
