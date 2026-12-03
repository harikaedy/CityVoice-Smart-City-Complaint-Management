"""Persistence for the `complaints` collection."""

from datetime import datetime
from typing import Any

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import DESCENDING, ReturnDocument

from app.core.database import COMPLAINTS
from app.domain.enums import ComplaintStatus, Urgency
from app.repositories.base import Document, MongoSession, without_id
from app.schemas.complaint import ComplaintDocument, ComplaintFilters
from app.schemas.stats import ComplaintCounts

_NEWEST_FIRST = [("createdAt", DESCENDING)]


class ComplaintRepository:
    def __init__(self, db: AsyncIOMotorDatabase) -> None:
        self._collection: AsyncIOMotorCollection = db[COMPLAINTS]

    @staticmethod
    def _query(filters: ComplaintFilters) -> Document:
        query: Document = {}
        if filters.status is not None:
            query["status"] = str(filters.status)
        if filters.urgency is not None:
            query["urgency"] = str(filters.urgency)
        if filters.category is not None:
            query["category"] = filters.category
        return query

    @staticmethod
    def _to_model(doc: Document) -> ComplaintDocument:
        return ComplaintDocument.model_validate(without_id(doc))

    async def insert(self, complaint: ComplaintDocument, session: MongoSession = None) -> None:
        await self._collection.insert_one(complaint.to_mongo(), session=session)

    async def insert_many(
        self, complaints: list[ComplaintDocument], session: MongoSession = None
    ) -> int:
        if not complaints:
            return 0
        result = await self._collection.insert_many(
            [c.to_mongo() for c in complaints], ordered=True, session=session
        )
        return len(result.inserted_ids)

    async def delete_seeded(self, session: MongoSession = None) -> int:
        result = await self._collection.delete_many({"seed": True}, session=session)
        return result.deleted_count

    async def get_by_ticket_id(
        self, ticket_id: str, session: MongoSession = None
    ) -> ComplaintDocument | None:
        doc = await self._collection.find_one({"ticketId": ticket_id}, session=session)
        return self._to_model(doc) if doc is not None else None

    async def search(
        self,
        filters: ComplaintFilters,
        limit: int,
        offset: int,
        session: MongoSession = None,
    ) -> list[ComplaintDocument]:
        """One page of complaints matching `filters`, newest first."""
        cursor = (
            self._collection.find(self._query(filters), session=session)
            .sort(_NEWEST_FIRST)
            .skip(offset)
            .limit(limit)
        )
        return [self._to_model(doc) async for doc in cursor]

    async def count(self, filters: ComplaintFilters, session: MongoSession = None) -> int:
        return await self._collection.count_documents(self._query(filters), session=session)

    async def search_by_owner(
        self, owner_id: str, limit: int, offset: int, session: MongoSession = None
    ) -> list[ComplaintDocument]:
        """One page of a user's own complaints, newest first (index ownerId_createdAt)."""
        cursor = (
            self._collection.find({"ownerId": owner_id}, session=session)
            .sort(_NEWEST_FIRST)
            .skip(offset)
            .limit(limit)
        )
        return [self._to_model(doc) async for doc in cursor]

    async def count_by_owner(self, owner_id: str, session: MongoSession = None) -> int:
        return await self._collection.count_documents({"ownerId": owner_id}, session=session)

    async def update_status(
        self,
        ticket_id: str,
        new_status: ComplaintStatus,
        at: datetime,
        *,
        expected_status: ComplaintStatus | None = None,
        expected_version: int | None = None,
        session: MongoSession = None,
    ) -> ComplaintDocument | None:
        """Compare-and-set status change.

        Returns the updated document, or None when no document matched
        (missing ticket, or the expected status/version no longer holds).
        """
        query: Document = {"ticketId": ticket_id}
        if expected_status is not None:
            query["status"] = str(expected_status)
        if expected_version is not None:
            query["version"] = expected_version
        doc = await self._collection.find_one_and_update(
            query,
            {
                "$set": {"status": str(new_status), "updatedAt": at},
                "$inc": {"version": 1},
                "$push": {"statusHistory": {"status": str(new_status), "at": at}},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        return self._to_model(doc) if doc is not None else None

    # ---- deferred re-triage -------------------------------------------------
    # Every write below filters on `triage.pending: true` (compare-and-set), so
    # a redelivered or concurrent re-triage can never apply twice, and none of
    # them touch status, statusHistory or version.

    async def apply_ai_triage(
        self,
        ticket_id: str,
        *,
        category: str,
        department: str,
        urgency: Urgency,
        ai_summary: str,
        at: datetime,
        provider: str | None = None,
        session: MongoSession = None,
    ) -> bool:
        """Replace a pending fallback triage with an AI result. False when the
        complaint is missing or no longer pending."""
        result = await self._collection.update_one(
            {"ticketId": ticket_id, "triage.pending": True},
            {
                "$set": {
                    "category": category,
                    "department": department,
                    "urgency": str(urgency),
                    "aiSummary": ai_summary,
                    "triage.source": "ai",
                    "triage.provider": provider,
                    "triage.pending": False,
                    "triage.updatedAt": at,
                },
                "$inc": {"triage.attempts": 1},
            },
            session=session,
        )
        return result.matched_count == 1

    async def record_triage_attempt(
        self,
        ticket_id: str,
        *,
        at: datetime,
        give_up: bool,
        session: MongoSession = None,
    ) -> bool:
        """Count a re-triage attempt that still fell back. With `give_up` the
        fallback values are kept and the complaint stops being pending."""
        update: Document = {
            "$set": {"triage.updatedAt": at},
            "$inc": {"triage.attempts": 1},
        }
        if give_up:
            update["$set"]["triage.pending"] = False
        result = await self._collection.update_one(
            {"ticketId": ticket_id, "triage.pending": True}, update, session=session
        )
        return result.matched_count == 1

    async def aggregate_counts(self, session: MongoSession = None) -> ComplaintCounts:
        """Totals for the dashboard in a single round trip ($facet)."""
        pipeline: list[dict[str, Any]] = [
            {
                "$facet": {
                    "total": [{"$count": "n"}],
                    "byStatus": [{"$group": {"_id": "$status", "count": {"$sum": 1}}}],
                    "byCategory": [
                        {"$group": {"_id": "$category", "count": {"$sum": 1}}},
                        {"$sort": {"count": -1, "_id": 1}},
                    ],
                    "criticalOpen": [
                        {
                            "$match": {
                                "urgency": str(Urgency.CRITICAL),
                                "status": {"$ne": str(ComplaintStatus.RESOLVED)},
                            }
                        },
                        {"$count": "n"},
                    ],
                }
            }
        ]
        results = await self._collection.aggregate(pipeline, session=session).to_list(length=1)
        facets: Document = results[0] if results else {}

        def _single(name: str) -> int:
            rows = facets.get(name) or []
            return int(rows[0]["n"]) if rows else 0

        def _grouped(name: str) -> dict[str, int]:
            return {
                str(row["_id"]): int(row["count"])
                for row in facets.get(name) or []
                if row.get("_id") is not None
            }

        return ComplaintCounts(
            total=_single("total"),
            by_status=_grouped("byStatus"),
            by_category=_grouped("byCategory"),
            critical_open=_single("criticalOpen"),
        )
