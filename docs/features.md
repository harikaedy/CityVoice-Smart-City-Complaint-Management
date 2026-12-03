# CityVoice — Feature Backlog

Companion to [`design.md`](./design.md). The **core** (submit → AI triage → dashboard →
tracking) is defined there; this file is everything *beyond* it, ranked so we always know
the next-best thing to build.

**Legend** — Effort: `S` <1h · `M` 1–3h · `L` half-day+ · Impact: ⭐ (nice) → ⭐⭐⭐ (judge-winning)

---

## Tier 0 — Grab these IF ahead of schedule in the 10h (cheap, high payoff)

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Analytics chart row** (by category, by status, critical count over time) | S | ⭐⭐⭐ | Already the planned "wow". Recharts. |
| **Tamil / multilingual intake** — citizen writes in Tamil, AI triages in English | S | ⭐⭐⭐ | Huge for a Tamil Nadu (NIRAL) audience. Mistral handles it in the same call — near-free, massive local credibility. |
| **Status timeline** on the tracking page (New → In Progress → Resolved with timestamps) | S | ⭐⭐ | Makes tracking feel like a real product. |
| **Auto-acknowledgement message** to citizen, AI-generated | S | ⭐⭐ | "Thanks — your sanitation issue is routed to Public Health, expect an update in 48h." One extra Mistral call. |
| **Seed-data realism + a demo "reset"** button | S | ⭐⭐ | Dashboard never looks empty; lets judges re-run the demo. |

## Tier 1 — Strong Phase-2 additions (right after the hackathon)

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Duplicate / cluster detection** — "12 reports about the same pothole" | M | ⭐⭐⭐ | AI embeddings or category+location grouping. Huge real-world value; cut from core only for time. |
| **Map / heatmap view** of complaints by location | M | ⭐⭐⭐ | Leaflet + pins; hotspot heatmap by ward. Very visual. |
| **Upvote / "me too"** on existing complaints | S | ⭐⭐ | Surfaces what matters most to citizens; feeds priority scoring. |
| **Priority score** = urgency × duplicate count × location density | M | ⭐⭐ | Smarter ranking than urgency alone. |
| **Photo analysis** — AI infers issue type from the uploaded image | M | ⭐⭐ | Vision model; validates/augments the text triage. |
| **Officer notes / internal comments** on a complaint | S | ⭐ | Collaboration inside a ticket. |
| **Export reports** (PDF / CSV) from the dashboard | S | ⭐ | Officials love exports. |

## Tier 2 — Productionizing (needs real backend maturity)

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Auth** — citizen login (OTP) + officer accounts | M | ⭐ | Deliberately *out* of the hackathon; needed for real use. |
| **Role-based departments** — each officer sees only their department's queue | M | ⭐⭐ | Build on auth. |
| **SLA tracking + breach alerts** — countdown per category, escalate on breach | M | ⭐⭐ | "Resolve within 48h" with visible timers. |
| **Notifications** — email / SMS / WhatsApp on status change | M | ⭐⭐ | WhatsApp intake is especially relevant in India. |
| **Assignment** — route a ticket to a specific officer | S | ⭐ | |
| **Audit log** — who changed what, when | S | ⭐ | Governance/compliance. |
| **Real-time dashboard** — WebSocket live updates | M | ⭐⭐ | Dashboard updates as complaints arrive, no refresh. |

## Tier 3 — Ambitious / long-term

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Conversational intake** — chatbot files the complaint via dialogue | L | ⭐⭐ | Lowers barrier for non-technical citizens. |
| **WhatsApp bot intake** — report an issue by messaging a number | L | ⭐⭐⭐ | Meets Indian citizens where they already are. |
| **Public transparency portal** — open, anonymized data + resolution stats | M | ⭐⭐ | Builds civic trust. |
| **PWA / offline** — install on phone, submit offline, sync later | L | ⭐ | Low-connectivity areas. |
| **Trend forecasting** — predict issue spikes by season/ward | L | ⭐ | Proactive governance. |
| **Multi-city / tenant** support | L | ⭐ | Scale the product beyond one municipality. |

---

## Demo-day shortlist (if asked "what's next?")

Lead with these three — they're credible, locally relevant, and clearly build on the core:
1. **Tamil multilingual intake** (may already be in — Tier 0)
2. **Duplicate clustering + map heatmap** (shows scale intelligence)
3. **WhatsApp intake** (meets citizens where they are)
