# CityVoice — Feature Backlog

Companion to [`design.md`](./design.md). The **core** (submit → AI triage → dashboard →
tracking) is defined there; this file is everything *beyond* it, ranked so we always know
the next-best thing to build.

**Legend**
- Effort: `S` <1h · `M` 1–3h · `L` half-day+
- Impact: ⭐ (nice) → ⭐⭐⭐ (judge-winning)
- Status: ✅ done · 📌 designed, future implementation (see `docs/future/`) · ⬜ backlog · ↪ superseded

---

## Tier G — Tamil Nadu governance hierarchy & RBAC (📌 future implementation)

Full design: [`governance-rbac.md`](./future/governance-rbac.md). It replaces the flat
citizen/admin model with the real TN chain (CM → Ministers → Secretaries → HoDs →
District/Field officers), plus MLAs and Collectors.

| Feature | Effort | Impact | Status | Note |
|---------|:---:|:---:|:---:|------|
| **TN departments, areas & topics as config**: Secretariat departments; 38 districts → 234 constituencies; topic → department | M | ⭐⭐⭐ | 📌 | `backend/config/*.json`. The CM holds 11 departments directly. |
| **Positions & delegated hierarchy**: each person adds people below them, within their own departments and area | L | ⭐⭐⭐ | 📌 | Seats, not people; occupancy history kept |
| **Scope-based visibility**: everyone sees exactly the complaints their departments × area cover | M | ⭐⭐⭐ | 📌 | One indexed query; list, stats and dashboard all scoped |
| **Department × area routing**: a complaint goes to the most specific field officer, never left unrouted | M | ⭐⭐⭐ | 📌 | Falls back up the chain to the minister or CM |
| **MLA watch, comment & escalate** for their constituency | M | ⭐⭐⭐ | 📌 | MLAs don't resolve complaints |
| **Collector view**: all departments in their district | S | ⭐⭐ | 📌 | Falls out of scope automatically |
| **Status changes only by the assignee or someone above it** | S | ⭐⭐ | 📌 | Plus reassign, and transfer to another department when the AI got it wrong |
| **Officials' comment thread** on each complaint | S | ⭐⭐ | 📌 | Replaces the Tier 1 "officer notes" item |
| **Escalation one level up the chain**, with an "Escalated to me" queue | S | ⭐⭐⭐ | 📌 | Manual in v1 |
| **Automatic re-routing when the structure changes** (outbox `org.position_changed`) | M | ⭐⭐ | 📌 | A new field officer picks up their area's open complaints |
| **"My team" tree screen**: add, edit, vacate and remove positions | M | ⭐⭐⭐ | 📌 | |
| **System Admin console**: set the CM, MLA seats, repair the tree | M | ⭐⭐ | 📌 | `ADMIN_EMAILS`; no access to complaints |
| **Submit form: District → Constituency** dropdowns | S | ⭐⭐ | 📌 | Required new fields |
| **Demo seed with a realistic TN hierarchy** | S | ⭐⭐⭐ | 📌 | Chennai, Saidapet/Velachery, CM + 2–3 ministers |

**Governance extensions (after v1)**

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Ward / local-body areas** (corporation zones and wards, panchayats) | M | ⭐⭐ | Finer routing below constituency |
| **Urban vs rural topic routing** (e.g. city water → water board, village water → Rural Development) | S | ⭐⭐ | Topic config gains `urban`/`rural` departments |
| **Automatic escalation on deadline breach**, up `assignedPath` | M | ⭐⭐⭐ | Builds on manual escalation + outbox |
| **Notifications** to the assignee, the MLA and the citizen (email / SMS / WhatsApp) | M | ⭐⭐⭐ | New outbox handlers |
| **Public updates** visible to the citizen (alongside the internal thread) | S | ⭐⭐ | |
| **Constituency inferred from GPS / map pin** | M | ⭐⭐ | Polygon lookup |
| **Tamil-language UI** | M | ⭐⭐⭐ | Department names already carry `nameTa` |

## Tier 0 — Quick wins (cheap, high payoff)

| Feature | Effort | Impact | Status | Note |
|---------|:---:|:---:|:---:|------|
| **Analytics chart row** (by category, by status, critical count) | S | ⭐⭐⭐ | ✅ | Recharts on the admin dashboard |
| **Tamil / multilingual intake**: citizen writes in Tamil, AI triages in English | S | ⭐⭐⭐ | ✅ | Works on Groq / Gemini |
| **Status timeline** on the tracking page | S | ⭐⭐ | ✅ | |
| **Auto-acknowledgement message** to the citizen, AI-generated | S | ⭐⭐ | ⬜ | One extra AI call |
| **Seed-data realism + a demo "reset"** button | S | ⭐⭐ | ⬜ | Seed exists; reset button not yet |

## Tier 1 — Strong additions

| Feature | Effort | Impact | Status | Note |
|---------|:---:|:---:|:---:|------|
| **Duplicate / cluster detection**: "12 reports about the same pothole" | M | ⭐⭐⭐ | ⬜ | Topic + constituency grouping makes this easier now |
| **Map / heatmap view** of complaints by location | M | ⭐⭐⭐ | ⬜ | By constituency or ward |
| **Upvote / "me too"** on existing complaints | S | ⭐⭐ | ⬜ | |
| **Priority score** = urgency × duplicate count × location density | M | ⭐⭐ | ⬜ | |
| **Photo analysis**: AI infers issue type from the photo | M | ⭐⭐ | ⬜ | |
| **Officer notes / internal comments** | S | ⭐ | ↪ | Superseded by the Tier G officials' thread |
| **Export reports** (PDF / CSV) | S | ⭐ | ⬜ | Scoped to the viewer |

## Tier 2 — Productionizing

| Feature | Effort | Impact | Status | Note |
|---------|:---:|:---:|:---:|------|
| **Auth**: citizen + officer sign-in | M | ⭐ | ✅ | Google sign-in, httpOnly sessions |
| **Role-based departments** | M | ⭐⭐ | ↪ | Superseded by Tier G scope-based positions |
| **Assignment** to a specific officer | S | ⭐ | ↪ | Superseded by Tier G routing + reassign |
| **Audit log**: who changed what, when | S | ⭐ | ✅ | `audit_log` via the outbox |
| **SLA tracking + breach alerts** | M | ⭐⭐ | ⬜ | See governance extensions (auto-escalation) |
| **Notifications** | M | ⭐⭐ | ⬜ | See governance extensions |
| **Real-time dashboard** (WebSocket) | M | ⭐⭐ | ⬜ | Auto-refresh every 10 s is in place |

## Tier 3 — Ambitious / long-term

| Feature | Effort | Impact | Note |
|---------|:---:|:---:|------|
| **Conversational intake**: a chatbot files the complaint | L | ⭐⭐ | |
| **WhatsApp bot intake** | L | ⭐⭐⭐ | Meets Indian citizens where they already are |
| **Public transparency portal**: open, anonymized data + resolution stats | M | ⭐⭐ | Per department / district |
| **PWA / offline** | L | ⭐ | |
| **Trend forecasting** by season / district | L | ⭐ | |
| **Other states** | L | ⭐ | The config-driven departments/areas make this possible |

---

## Demo-day shortlist (if asked "what's next?")

1. **The real TN governance chain**: a complaint lands with the right officer, and the CM, minister, Collector and MLA all see it at their own level (Tier G).
2. **Escalation and accountability**: the "Escalated to me" queue, and later automatic escalation on deadline breach.
3. **WhatsApp intake + notifications**: meet citizens where they already are.
