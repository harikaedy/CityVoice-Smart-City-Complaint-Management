"""Seed 15 realistic, already-triaged complaints (no AI calls), each pinned
at its real place (coordinates + area name, `locationSource: "map"`).

    python -m app.seed

Idempotent: deletes previous `seed: True` documents first. Fixed IDs
CV-1001..CV-1015; the ticket sequence is raised to at least 1015 so live
tickets never collide with them.
"""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.database import mongo
from app.core.logging import setup_logging
from app.domain.enums import ComplaintStatus, LocationSource, Urgency
from app.domain.taxonomy import department_for
from app.repositories.complaint_repository import ComplaintRepository
from app.repositories.counter_repository import (
    TICKET_SEQUENCE,
    TICKET_SEQUENCE_FLOOR,
    CounterRepository,
)
from app.schemas.complaint import (
    ComplaintDocument,
    Coordinates,
    StatusHistoryEntry,
    TriageState,
)

NEW = ComplaintStatus.NEW
IN_PROGRESS = ComplaintStatus.IN_PROGRESS
RESOLVED = ComplaintStatus.RESOLVED


@dataclass(frozen=True)
class SeedComplaint:
    description: str
    location: str
    category: str
    urgency: Urgency
    summary: str
    days_ago: float
    # Status path after "New", each with hours elapsed since creation.
    transitions: tuple[tuple[ComplaintStatus, float], ...] = ()


SEED: tuple[SeedComplaint, ...] = (
    SeedComplaint(
        "Sewage water has been overflowing onto the road right in front of the Corporation "
        "school for 3 days. Children walk through it every morning and the smell is unbearable.",
        "Jones Road, Saidapet, Chennai",
        "Drainage & Sewage",
        Urgency.CRITICAL,
        "Sewage overflow outside Saidapet school for 3 days, child safety risk",
        9.5,
        ((IN_PROGRESS, 5),),
    ),
    SeedComplaint(
        "Huge pothole near the Vadapalani signal on Arcot Road. Two bikers fell last night. "
        "It fills with rain water and nobody can see it after dark.",
        "Arcot Road, Vadapalani, Chennai",
        "Roads & Potholes",
        Urgency.HIGH,
        "Deep hidden pothole at Vadapalani signal causing bike accidents",
        0.4,
    ),
    SeedComplaint(
        "வேளச்சேரி 100 அடி சாலையில் கடந்த ஒரு வாரமாக தெரு விளக்குகள் எரியவில்லை. "
        "இரவில் பெண்கள் நடந்து செல்ல மிகவும் பயமாக உள்ளது.",
        "100 Feet Road, Velachery, Chennai",
        "Street Lighting",
        Urgency.HIGH,
        "Streetlights out for a week on Velachery 100 Feet Road, unsafe for women",
        8.2,
        ((IN_PROGRESS, 10), (RESOLVED, 52)),
    ),
    SeedComplaint(
        "No drinking water supply in our street for 5 days. The Metro Water lorry is also not "
        "coming. Around 40 families including elderly people are affected.",
        "Kannagi Nagar, Thoraipakkam, Chennai",
        "Water Supply",
        Urgency.CRITICAL,
        "No drinking water for 5 days affecting 40 families in Kannagi Nagar",
        2.1,
        ((IN_PROGRESS, 3),),
    ),
    SeedComplaint(
        "A live electric wire fell near the bus stop after last night's rain and is sparking. "
        "People waiting for the bus are standing very close to it.",
        "Anna Salai, Thousand Lights, Chennai",
        "Electricity",
        Urgency.CRITICAL,
        "Live sparking wire fallen near Anna Salai bus stop",
        6.8,
        ((IN_PROGRESS, 1), (RESOLVED, 4)),
    ),
    SeedComplaint(
        "Garbage has not been collected for over a week near the Koyambedu market back gate. "
        "It smells terrible and stray dogs are spreading it across the road.",
        "Koyambedu Market, Chennai",
        "Sanitation & Waste",
        Urgency.HIGH,
        "Uncollected garbage for a week at Koyambedu market back gate",
        1.3,
    ),
    SeedComplaint(
        "Construction work on the next plot goes on past midnight with loud machines every "
        "single day. Nobody on our street can sleep.",
        "2nd Avenue, Anna Nagar West, Chennai",
        "Noise & Nuisance",
        Urgency.LOW,
        "Late-night construction noise every day in Anna Nagar West",
        3.6,
    ),
    SeedComplaint(
        "The children's play equipment in the park is broken and rusted. The swing chain is "
        "hanging loose and a child got hurt last week.",
        "Nageswara Rao Park, Mylapore, Chennai",
        "Parks & Public Spaces",
        Urgency.LOW,
        "Broken, rusted play equipment in Nageswara Rao Park",
        7.4,
        ((IN_PROGRESS, 30),),
    ),
    SeedComplaint(
        "தாம்பரம் பேருந்து நிலையம் அருகே தேங்கிய நீரில் கொசுக்கள் அதிகமாக உள்ளன. "
        "எங்கள் தெருவில் மூன்று பேருக்கு டெங்கு காய்ச்சல் வந்துள்ளது.",
        "Tambaram Bus Stand, Tambaram, Chennai",
        "Public Health",
        Urgency.HIGH,
        "Mosquito breeding near Tambaram bus stand, three dengue cases on street",
        0.9,
    ),
    SeedComplaint(
        "The storm water drain is blocked with plastic and silt. The whole street floods knee "
        "deep even after light rain and water enters houses.",
        "Pulianthope High Road, Pulianthope, Chennai",
        "Drainage & Sewage",
        Urgency.HIGH,
        "Blocked storm drain floods Pulianthope street knee-deep",
        9.9,
        ((IN_PROGRESS, 20), (RESOLVED, 70)),
    ),
    SeedComplaint(
        "The speed breaker paint near the Panagal Park junction has faded completely and "
        "vehicles are not slowing down for pedestrians.",
        "Panagal Park, T. Nagar, Chennai",
        "Roads & Potholes",
        Urgency.LOW,
        "Faded speed breaker markings at Panagal Park junction",
        5.5,
        ((RESOLVED, 40),),
    ),
    SeedComplaint(
        "Tap water has been coming muddy and smelling bad since Monday. We are afraid to use it "
        "even for cooking.",
        "Paper Mills Road, Perambur, Chennai",
        "Water Supply",
        Urgency.HIGH,
        "Muddy, foul-smelling tap water in Perambur since Monday",
        0.2,
    ),
    SeedComplaint(
        "Frequent power cuts every evening between 7 and 9 pm for the past two weeks. "
        "Small units in the estate are losing production.",
        "Ambattur Industrial Estate, Chennai",
        "Electricity",
        Urgency.HIGH,
        "Daily evening power cuts for two weeks in Ambattur estate",
        4.7,
        # Resolved, then reopened when the cuts came back.
        ((RESOLVED, 18), (IN_PROGRESS, 60)),
    ),
    SeedComplaint(
        "Open manhole without a cover on Gandhi Road right next to the primary school. "
        "A child almost fell in yesterday evening.",
        "Gandhi Road, Kanchipuram, Tamil Nadu",
        "Drainage & Sewage",
        Urgency.CRITICAL,
        "Uncovered manhole beside Kanchipuram primary school, child nearly fell",
        0.1,
    ),
    SeedComplaint(
        "One streetlight near the beach entrance keeps flickering all night and the stretch "
        "towards the temple is completely dark.",
        "Elliot's Beach, Besant Nagar, Chennai",
        "Street Lighting",
        Urgency.LOW,
        "Flickering streetlight at Besant Nagar beach entrance",
        6.1,
        ((IN_PROGRESS, 8), (RESOLVED, 26)),
    ),
)


@dataclass(frozen=True)
class SeedPlace:
    """Where a seed complaint is: real coordinates of the named place, the
    area name the reverse geocoder would give, and a plausible AI latency."""

    lat: float
    lng: float
    area_name: str
    triage_latency_ms: int


# Same order as SEED (CV-1001..CV-1015).
SEED_PLACES: tuple[SeedPlace, ...] = (
    SeedPlace(13.0213, 80.2231, "Saidapet, Chennai", 1180),
    SeedPlace(13.0502, 80.2121, "Vadapalani, Chennai", 940),
    SeedPlace(12.9791, 80.2181, "Velachery, Chennai", 1420),
    SeedPlace(12.9585, 80.2404, "Thoraipakkam, Chennai", 1060),
    SeedPlace(13.0588, 80.2550, "Thousand Lights, Chennai", 870),
    SeedPlace(13.0732, 80.1957, "Koyambedu, Chennai", 1230),
    SeedPlace(13.0889, 80.2035, "Anna Nagar West, Chennai", 990),
    SeedPlace(13.0339, 80.2668, "Mylapore, Chennai", 1310),
    SeedPlace(12.9246, 80.1173, "Tambaram, Chennai", 1540),
    SeedPlace(13.0995, 80.2640, "Pulianthope, Chennai", 1120),
    SeedPlace(13.0404, 80.2336, "T. Nagar, Chennai", 910),
    SeedPlace(13.1083, 80.2376, "Perambur, Chennai", 1270),
    SeedPlace(13.0957, 80.1622, "Ambattur, Chennai", 1050),
    SeedPlace(12.8342, 79.7036, "Gandhi Road, Kanchipuram", 1380),
    SeedPlace(12.9990, 80.2717, "Besant Nagar, Chennai", 960),
)
assert len(SEED_PLACES) == len(SEED), "every seed complaint needs a place"


def build_seed_documents(now: datetime) -> list[ComplaintDocument]:
    documents: list[ComplaintDocument] = []
    for index, (item, place) in enumerate(zip(SEED, SEED_PLACES, strict=True), start=1):
        created_at = now - timedelta(days=item.days_ago)
        history = [StatusHistoryEntry(status=NEW, at=created_at)]
        for status, hours in item.transitions:
            history.append(
                StatusHistoryEntry(status=status, at=created_at + timedelta(hours=hours))
            )
        documents.append(
            ComplaintDocument(
                ticket_id=f"CV-{1000 + index}",
                description=item.description,
                location=item.location,
                photo_url=None,
                category=item.category,
                department=department_for(item.category),
                urgency=item.urgency,
                ai_summary=item.summary,
                status=history[-1].status,
                status_history=history,
                created_at=created_at,
                updated_at=history[-1].at,
                triage=TriageState(
                    source="ai",
                    pending=False,
                    attempts=0,
                    updated_at=created_at,
                    latency_ms=place.triage_latency_ms,
                ),
                coordinates=Coordinates(lat=place.lat, lng=place.lng),
                location_source=LocationSource.MAP,
                area_name=place.area_name,
                version=len(history),
                seed=True,
            )
        )
    return documents


async def run_seed() -> int:
    settings = get_settings()
    setup_logging(settings.log_level)
    await mongo.connect(settings)
    try:
        await mongo.initialize()
        db = mongo.database
        complaints = ComplaintRepository(db)
        removed = await complaints.delete_seeded()
        inserted = await complaints.insert_many(build_seed_documents(utcnow()))
        await CounterRepository(db).ensure_at_least(TICKET_SEQUENCE, TICKET_SEQUENCE_FLOOR)
    finally:
        await mongo.close()
    print(f"Seed complete: removed {removed}, inserted {inserted} complaints (CV-1001..CV-1015).")
    return inserted


def main() -> None:
    asyncio.run(run_seed())


if __name__ == "__main__":
    main()
