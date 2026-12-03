"""Persistence for the `complaints` collection."""

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from motor.motor_asyncio import AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING, ReturnDocument

from app.core.database import COMPLAINTS
from app.domain.enums import ComplaintSort, ComplaintStatus, Urgency
from app.domain.public_listing import bounding_box
from app.repositories.base import Document, MongoSession, without_id
from app.schemas.complaint import ComplaintDocument, ComplaintFilters
from app.schemas.public_complaint import PublicComplaintFilters, PublicSort
from app.schemas.stats import ComplaintCounts, PublicCounts

# Public list: the only fields it may read. Never description, photo, owner or the point.
_PUBLIC_PROJECTION: Document = {
    "_id": 0,
    "ticketId": 1,
    "category": 1,
    "department": 1,
    "urgency": 1,
    "status": 1,
    "areaName": 1,
    "createdAt": 1,
    "coordinates": 1,
}
_PUBLIC_RANK_FIELD = "_publicRank"
_IST = timezone(timedelta(hours=5, minutes=30))
_STATUS_RANK_EXPR: Document = {
    "$switch": {
        "branches": [
            {"case": {"$eq": ["$status", str(ComplaintStatus.NEW)]}, "then": 0},
            {"case": {"$eq": ["$status", str(ComplaintStatus.IN_PROGRESS)]}, "then": 1},
        ],
        "default": 2,
    }
}


def _ist_midnight(day: date) -> datetime:
    """Start of a calendar day in India Standard Time, as a UTC instant for Mongo."""
    return datetime(day.year, day.month, day.day, tzinfo=_IST).astimezone(timezone.utc)

_NEWEST_FIRST = [("createdAt", DESCENDING)]
_OLDEST_FIRST = [("createdAt", ASCENDING)]
_URGENCY_RANK_FIELD = "_urgencyRank"
# Critical > High > Low; anything unexpected sorts last.
_URGENCY_RANK = {
    "$cond": [
        {"$eq": ["$urgency", str(Urgency.CRITICAL)]},
        0,
        {
            "$cond": [
                {"$eq": ["$urgency", str(Urgency.HIGH)]},
                1,
                {"$cond": [{"$eq": ["$urgency", str(Urgency.LOW)]}, 2, 3]},
            ]
        },
    ]
}
_TICKET_DIGITS = re.compile(r"^\d+$")


def _search_clause(q: str) -> Document:
    """Ticket ID prefix (case-insensitive; bare digits mean `CV-<digits>`), or a
    case-insensitive literal match in the AI summary or the location.

    The text is regex-escaped, so user input can never act as a pattern. No
    text index: Tamil tokenisation is poor, and the data set is small.
    """
    ticket_prefix = f"CV-{q}" if _TICKET_DIGITS.match(q) else q.upper()
    text = re.escape(q)
    return {
        "$or": [
            # Anchored and case-sensitive against upper-case IDs: uses uniq_ticketId.
            {"ticketId": {"$regex": "^" + re.escape(ticket_prefix)}},
            {"aiSummary": {"$regex": text, "$options": "i"}},
            {"location": {"$regex": text, "$options": "i"}},
        ]
    }


def _status_clause(statuses: list[ComplaintStatus]) -> Any:
    if len(statuses) == 1:
        return str(statuses[0])
    return {"$in": [str(status) for status in statuses]}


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
        if filters.q:
            query.update(_search_clause(filters.q))
        return query

    @staticmethod
    def _owner_query(owner_id: str, statuses: list[ComplaintStatus] | None) -> Document:
        query: Document = {"ownerId": owner_id}
        if statuses:
            query["status"] = _status_clause(statuses)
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
        """One page of complaints matching `filters`, in `filters.sort` order."""
        query = self._query(filters)
        if filters.sort == ComplaintSort.URGENCY:
            # A custom order needs a computed rank, hence an aggregation.
            pipeline: list[Document] = [
                {"$match": query},
                {"$addFields": {_URGENCY_RANK_FIELD: _URGENCY_RANK}},
                {"$sort": {_URGENCY_RANK_FIELD: 1, "createdAt": -1}},
                {"$skip": offset},
                {"$limit": limit},
                {"$project": {_URGENCY_RANK_FIELD: 0}},
            ]
            docs = await self._collection.aggregate(pipeline, session=session).to_list(length=limit)
            return [self._to_model(doc) for doc in docs]
        order = _OLDEST_FIRST if filters.sort == ComplaintSort.OLDEST else _NEWEST_FIRST
        cursor = (
            self._collection.find(query, session=session).sort(order).skip(offset).limit(limit)
        )
        return [self._to_model(doc) async for doc in cursor]

    async def count(self, filters: ComplaintFilters, session: MongoSession = None) -> int:
        return await self._collection.count_documents(self._query(filters), session=session)

    async def search_by_owner(
        self,
        owner_id: str,
        limit: int,
        offset: int,
        *,
        statuses: list[ComplaintStatus] | None = None,
        session: MongoSession = None,
    ) -> list[ComplaintDocument]:
        """One page of a user's own complaints, newest first (index ownerId_createdAt)."""
        cursor = (
            self._collection.find(self._owner_query(owner_id, statuses), session=session)
            .sort(_NEWEST_FIRST)
            .skip(offset)
            .limit(limit)
        )
        return [self._to_model(doc) async for doc in cursor]

    async def count_by_owner(
        self,
        owner_id: str,
        *,
        statuses: list[ComplaintStatus] | None = None,
        session: MongoSession = None,
    ) -> int:
        return await self._collection.count_documents(
            self._owner_query(owner_id, statuses), session=session
        )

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

    # ---- public list (no sign-in) -------------------------------------------

    @staticmethod
    def _public_query(filters: PublicComplaintFilters) -> Document:
        query: Document = {}
        if filters.status is not None:
            query["status"] = str(filters.status)
        if filters.urgency is not None:
            query["urgency"] = str(filters.urgency)
        if filters.category is not None:
            query["category"] = filters.category
        if filters.department is not None:
            query["department"] = filters.department
        if filters.area:
            # Literal, case-insensitive match on the area name or the typed location.
            pattern = re.escape(filters.area)
            query["$or"] = [
                {"areaName": {"$regex": pattern, "$options": "i"}},
                {"location": {"$regex": pattern, "$options": "i"}},
            ]
        created: Document = {}
        if filters.from_ is not None:
            created["$gte"] = _ist_midnight(filters.from_)
        if filters.to is not None:
            created["$lt"] = _ist_midnight(filters.to + timedelta(days=1))
        if created:
            query["createdAt"] = created
        if filters.is_near and filters.lat is not None and filters.lng is not None:
            # Bounding box prefilter; the exact circle check happens in the service.
            min_lat, max_lat, min_lng, max_lng = bounding_box(
                filters.lat, filters.lng, filters.radius_km
            )
            query["coordinates.lat"] = {"$gte": min_lat, "$lte": max_lat}
            query["coordinates.lng"] = {"$gte": min_lng, "$lte": max_lng}
        return query

    async def search_public(
        self, filters: PublicComplaintFilters, session: MongoSession = None
    ) -> list[Document]:
        """One page of the public list (not near-me mode), projected to safe fields.

        Newest and oldest are plain sorted finds. Urgency and status need a
        computed rank, so they aggregate.
        """
        query = self._public_query(filters)
        if filters.sort in (PublicSort.URGENCY, PublicSort.STATUS):
            rank = (
                _URGENCY_RANK if filters.sort == PublicSort.URGENCY else _STATUS_RANK_EXPR
            )
            pipeline: list[Document] = [
                {"$match": query},
                {"$addFields": {_PUBLIC_RANK_FIELD: rank}},
                {"$sort": {_PUBLIC_RANK_FIELD: 1, "createdAt": -1}},
                {"$skip": filters.offset},
                {"$limit": filters.limit},
                {"$project": _PUBLIC_PROJECTION},
            ]
            return await self._collection.aggregate(pipeline, session=session).to_list(
                length=filters.limit
            )
        order = _OLDEST_FIRST if filters.sort == PublicSort.OLDEST else _NEWEST_FIRST
        cursor = (
            self._collection.find(query, _PUBLIC_PROJECTION, session=session)
            .sort(order)
            .skip(filters.offset)
            .limit(filters.limit)
        )
        return [doc async for doc in cursor]

    async def count_public(
        self, filters: PublicComplaintFilters, session: MongoSession = None
    ) -> int:
        return await self._collection.count_documents(
            self._public_query(filters), session=session
        )

    async def near_candidates(
        self, filters: PublicComplaintFilters, session: MongoSession = None
    ) -> list[Document]:
        """Every complaint in the near-me bounding box that matches the other
        filters. The exact distance check, sort and paging happen in the service."""
        cursor = self._collection.find(self._public_query(filters), _PUBLIC_PROJECTION, session=session)
        return await cursor.to_list(length=None)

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

    async def aggregate_public_counts(self, session: MongoSession = None) -> PublicCounts:
        """Aggregates for the signed-out home page, in one round trip. No
        complaint content leaves this method."""
        pipeline: list[dict[str, Any]] = [
            {
                "$facet": {
                    "total": [{"$count": "n"}],
                    "resolved": [
                        {"$match": {"status": str(ComplaintStatus.RESOLVED)}},
                        {"$count": "n"},
                    ],
                    "latency": [
                        {
                            "$match": {
                                "triage.source": "ai",
                                "triage.latencyMs": {"$type": "number"},
                            }
                        },
                        {"$group": {"_id": None, "avg": {"$avg": "$triage.latencyMs"}}},
                    ],
                }
            }
        ]
        results = await self._collection.aggregate(pipeline, session=session).to_list(length=1)
        facets: Document = results[0] if results else {}

        def _single(name: str) -> int:
            rows = facets.get(name) or []
            return int(rows[0]["n"]) if rows else 0

        latency_rows = facets.get("latency") or []
        average = latency_rows[0].get("avg") if latency_rows else None
        return PublicCounts(
            total=_single("total"),
            resolved=_single("resolved"),
            avg_triage_ms=float(average) if isinstance(average, int | float) else None,
        )
