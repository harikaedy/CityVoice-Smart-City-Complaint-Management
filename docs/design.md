# CityVoice — Design Doc

**Problem statement:** N-SG-12 (Smart Public Complaint Management) · NIRAL Hackathon 2026
**Date:** 2026-12-03
**Constraints:** software-only · playing to win · 1–2 people · **< 10 hours**
**Related:** [`features.md`](./features.md) (feature backlog) · [`fault-tolerance.md`](./fault-tolerance.md) (failure modes + TODO) · [`governance-rbac.md`](./future/governance-rbac.md) (Tamil Nadu hierarchy & RBAC design)

---

## 1. Intent & why

A public complaint platform where citizens report civic issues in plain language and
**AI instantly triages each one** (category, department, urgency). The pitch: government
complaint systems are slow because humans manually sort thousands of tickets — we make
that instant.

**Demo success:** a judge types a messy real-world complaint and watches it get correctly
categorized, prioritized, and routed in ~2 seconds, then flow across a live admin dashboard.

## 2. Goals / Non-goals / Anti-goal

**Goals**
- Citizen: submit a complaint → get AI triage + a tracking ID → check status later.
- Admin: see a triaged dashboard, filter, update status, resolve.
- Visible AI doing real work on stage.
- Seeded with ~15 realistic complaints so nothing looks empty.
- **Google sign-in (added 2026-12-03, scope change):** citizens and admins sign in with
  Google; admins come from an `ADMIN_EMAILS` allowlist. See §14.
- **Tamil Nadu governance hierarchy & RBAC (📌 future implementation, designed 2026-12-03):** complaints
  route by department × area to the responsible officer and are visible up the TN chain
  (CM → Ministers → Secretaries → HoDs → District/Field officers), to the Collector, and to
  the constituency's MLA. See §15 and [`governance-rbac.md`](./future/governance-rbac.md).

**Non-goals (deliberately out)**
- Real maps, email/SMS notifications, duplicate detection (first to cut),
  photo AI analysis, multi-city, mobile app. *(Auth was a non-goal until the scope change above.)*
- These are captured for later in [`features.md`](./features.md).

**Anti-goal (failure even if it runs):** a plain CRUD form + table with no visible
intelligence. If the AI isn't obviously working on stage, we've lost.

## 3. Constraints

- < 10 hours, 1–2 people.
- Two-service architecture (React + FastAPI) → budget ~30–45 min for CORS + Vite proxy wiring.
- Demo must not depend on anything flaky; AI output must be deterministic enough to never embarrass us.

## 4. Approaches considered

- **A — Next.js single app (rejected):** fewer moving parts, but user prefers React + FastAPI.
- **B — React + FastAPI + MongoDB + Mistral (CHOSEN):** user's chosen stack; clean
  separation, Python backend good for the AI call, Mongo Atlas gives real persistence +
  easy deploy.
- **C — In-memory / no DB (rejected):** fastest, but user wants MongoDB for real persistence.

**Chosen: B.**

## 5. Actors

| Role | What they do |
|------|-------------|
| Citizen | Submits a complaint (picks district + constituency), gets a tracking ID, tracks only their own |
| Official (holds a position) | Sees complaints in their scope (departments × area); the assigned officer and their chain update status |
| MLA | Watches their constituency's complaints; comments and escalates; does not resolve |
| Collector | Sees every department's complaints in their district; comments and escalates |
| System Admin (`ADMIN_EMAILS`) | Sets up the CM and MLA seats, repairs the hierarchy; no access to complaints |

*History:* v1 had no auth (one `/admin` route); §14 added Google sign-in with a flat
admin allowlist; §15 replaces that with the governance hierarchy.

## 6. End-to-end flow

```
CITIZEN                        AI LAYER                      ADMIN
Landing → Submit form  ──▶  Mistral triage (1 call)  ──▶  Dashboard (KPIs, table, charts)
   │                        returns category,                    │
   ▼                        department, urgency,                 ▼
Confirmation (ticket ID,    summary  ──▶ saved to Mongo    Open complaint → change status
 AI reading shown back)                                     New → In Progress → Resolved
   │                                                                │
   ▼                                                                ▼
Track status (by ticket ID) ◀──────────── status reflects back ────┘
```

**Magic moment:** Submit → AI triage → Confirmation. Raw text in, `Sanitation · Public
Health · 🔴 Critical` out, no human touch.

## 7. Screens (5 total)

1. **Landing** — hero + "Report an Issue" + "Track my complaint".
2. **Submit form** — description, location, optional photo, submit.
3. **Confirmation** — ticket ID + "how we categorized it" (AI tags).
4. **Track status** — enter ticket ID → status + timeline.
5. **Admin dashboard** — KPI row, filterable table, status controls, 1–2 charts.

## 8. Data model (one collection: `complaints`)

```
Complaint {
  _id            ObjectId
  ticketId       string   e.g. "CV-4821"
  description    string   citizen's raw text
  location       string
  photoUrl       string?  optional
  category       string   ← AI
  department     string   ← AI
  urgency        string   ← AI  (Critical | High | Low)
  aiSummary      string   ← AI
  status         string   (New | In Progress | Resolved)
  createdAt      datetime
}
```

## 9. AI triage (the differentiator)

- **One structured Mistral call** (`mistral-small-latest`, JSON mode / `response_format`).
- Prompt pins a **fixed category + department list** so output is consistent & demo-safe.
- Urgency keys off safety / scale / duration signals.
- Output strict JSON:

```json
{ "category": "Sanitation", "department": "Public Health Department",
  "urgency": "Critical", "summary": "Sewage overflow near school, 3 days, child safety risk" }
```

- Fallback: if the AI call fails/times out, default to `category: "General", urgency: "Low"`
  so submission never breaks on stage.

## 10. Tech stack

| Layer | Tech |
|-------|------|
| Frontend | React (Vite) + a chart lib (Recharts) |
| Backend | FastAPI (Python) |
| DB | MongoDB (Atlas free tier) via Motor/PyMongo |
| AI | Mistral API (`mistral-small-latest`, JSON mode) |
| Wiring | Vite dev proxy → FastAPI; CORS enabled on FastAPI |

## 11. API surface (FastAPI)

- `POST /complaints` → body `{description, location, photoUrl?}`; runs AI triage, saves,
  returns the created complaint incl. `ticketId` + AI tags.
- `GET /complaints` → list (admin), supports `?status=`, `?urgency=`, `?category=` filters.
- `GET /complaints/{ticketId}` → single (citizen tracking).
- `PATCH /complaints/{ticketId}` → `{status}` update (admin).
- `GET /stats` → KPI aggregates (totals, by category, critical count, by status).

## 12. Left to the builder

- Exact category/department taxonomy (propose a sensible civic list in the prompt).
- Visual styling / theme (clean, government-credible, demo-friendly).
- Seed data content (~15 varied, realistic complaints).
- Deploy targets (or run locally for the demo) — decide late.

## 13. Build order (10h sketch — detailed plan next)

1. (0–1h) Scaffold both services + Mongo Atlas + Vite proxy + CORS.
2. (1–3h) `POST /complaints` + submit form + confirmation.
3. (3–5h) **Mistral triage** — nail the prompt + JSON parsing + fallback.
4. (5–7h) Admin dashboard: table, filters, status PATCH, KPI row.
5. (7–9h) Charts + seed data + polish (loading/empty states).
6. (9–10h) Demo rehearsal + (optional) deploy.

## 14. Authentication — Google sign-in (scope change, 2026-12-03)

**Flow:** frontend renders the Google Identity Services button → receives a Google ID token →
`POST /api/v1/auth/google {credential}` → backend verifies the token with Google (audience =
`GOOGLE_CLIENT_ID`, issuer = Google, `email_verified`) → upserts a `users` doc → sets an
**httpOnly session cookie** `cv_session` (HS256 JWT, 8 h, claims: user id, email, role). The
frontend never stores tokens. The Client ID is served to the frontend by
`GET /api/v1/auth/config`, so it lives only in `backend/.env`.

**Roles:** recomputed at every login: `admin` if the email is in `ADMIN_EMAILS`, else `citizen`.

**Authorization**

| Endpoint | Citizen | Admin |
|----------|:---:|:---:|
| `POST /complaints` (stores the owner) | yes | yes |
| `GET /me/complaints` | own | own |
| `GET /complaints/{id}` (Track) | own only (others → 404) | all |
| `GET /complaints`, `PATCH /complaints/{id}`, `GET /stats` | 403 | yes |

**Decisions**
- Track requires sign-in and is owner-scoped, because sequential ticket IDs would otherwise be
  enumerable. A non-owner gets 404 (not 403) so existence isn't leaked.
- CSRF: `SameSite=Lax` cookie + JSON-only API. `Secure` flag via `COOKIE_SECURE` in prod.
- Demo fallback: `AUTH_DEV_LOGIN=true` enables `POST /auth/dev-login` (email-only). **Off by
  default**; never enable in a real deployment.

## 15. Tamil Nadu governance hierarchy & RBAC (📌 future implementation, designed 2026-12-03)

Full design: [`governance-rbac.md`](./future/governance-rbac.md). In short:

- **Positions, not people.** Each seat in the hierarchy (CM, Minister, Secretary, HoD,
  Collector, District officer, Field officer, MLA) has a **scope = departments × area**
  (state → 38 districts → 234 constituencies) and an occupant email. A transfer changes
  the occupant; the seat and its complaints stay.
- **Delegated management.** The System Admin sets up the CM and the MLA seats. From there
  each person adds positions **below themselves only**, within their own scope. The CM
  directly holds 11 departments and gives the rest to ministers, who add secretaries,
  and so on down the chain.
- **Routing.** The AI picks a topic, which maps to a department (config). The citizen
  picks district and constituency. The complaint goes to the most specific matching
  position in that department's chain, and is never unrouted (the CM covers everything).
  Changes to the structure re-route open complaints through the outbox.
- **Visibility = scope.** Everyone sees exactly the complaints their departments × area
  cover: a Collector sees every department in the district, an MLA sees every department
  in the constituency.
- **Acting.** Only the assigned position or someone above it in the chain changes status.
  MLAs and Collectors comment and escalate (escalation goes one level up).
- **Configuration.** Departments, areas and topic → department mapping live in
  `backend/config/*.json`, not code.
