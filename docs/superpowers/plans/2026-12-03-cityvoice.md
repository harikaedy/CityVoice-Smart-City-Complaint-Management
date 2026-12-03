# CityVoice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A public complaint platform where citizens submit issues in plain language, Mistral AI instantly triages them (category/department/urgency), and officers manage them on a live analytics dashboard.

**Architecture:** Two services — React (Vite) SPA + FastAPI backend — talking over a Vite dev proxy, with MongoDB Atlas for storage and one structured Mistral call per complaint for triage. Backend logic is test-driven; the React UI is built and manually verified against the demo script.

**Tech Stack:** React (Vite) + Recharts · FastAPI + Motor (async MongoDB) · MongoDB Atlas · Mistral API (`mistral-small-latest`, JSON mode) · pytest for backend tests.

**Spec:** `docs/design.md` (with `docs/features.md` for out-of-scope backlog)

## Global Constraints

- **Budget:** < 10 hours, 1–2 people. Prefer the smallest correct build over completeness.
- **No auth** — admin is an open `/admin` route (per spec non-goals).
- **AI must never break submission:** on any Mistral error/timeout, fall back to `category="General", department="General Administration", urgency="Low", summary=<first 120 chars of description>`.
- **One collection:** `complaints`. Fields exactly per spec §8.
- **Fixed taxonomy:** the triage prompt pins the category/department list (Task 2); the backend validates AI output against it and coerces unknowns to `General`.
- **Secrets in `.env`** (`MONGODB_URI`, `MISTRAL_API_KEY`), never committed; provide `.env.example`.
- **Ticket IDs:** format `CV-####` (4-digit zero-padded random/sequential), unique.

## Review Focus

Inputs the spec implies but no happy-path test exercises — most likely to bite during the demo:

1. **Mistral returns malformed/non-JSON or times out** → submission must still succeed with the fallback triage. *(test in Task 2)*
2. **Mistral returns a category/department outside the fixed taxonomy** → coerced to `General`, never stored raw. *(test in Task 2)*
3. **`GET`/`PATCH` with an unknown `ticketId`** → `404`, not a 500. *(test in Task 3)*
4. **`PATCH` with an invalid status value** (not New/In Progress/Resolved) → `422`, state unchanged. *(test in Task 3)*
5. **`/stats` on an empty collection** → returns zeroed aggregates, not an error (protects the dashboard's first paint). *(test in Task 4)*

---

### Task 1: Project scaffold + DB + CORS + Vite proxy

**Files:**
- Create: `backend/app/main.py`, `backend/app/config.py`, `backend/app/db.py`, `backend/requirements.txt`, `backend/.env.example`
- Create: `frontend/` (Vite React scaffold), `frontend/vite.config.js`
- Test: `backend/tests/test_health.py`

**Interfaces:**
- Produces: `app` (FastAPI instance) in `backend/app/main.py`; `get_db()` async accessor in `backend/app/db.py` returning the `complaints` collection; `settings` (pydantic-settings) in `config.py` exposing `mongodb_uri`, `mistral_api_key`, `db_name`.

- [ ] **Step 1: Write the failing test** — `test_health.py::test_health_ok`: `GET /health` returns `200` and `{"status": "ok"}`.
- [ ] **Step 2: Run test, verify it fails** — `pytest backend/tests/test_health.py -v` → FAIL (app not importable).
- [ ] **Step 3: Scaffold backend** — FastAPI app with CORS enabled for `http://localhost:5173`; `config.py` via `pydantic-settings`; `db.py` with Motor client + `get_db()`; `GET /health` route. Add `fastapi`, `uvicorn`, `motor`, `pydantic-settings`, `mistralai`, `pytest`, `httpx`, `mongomock-motor` to `requirements.txt`.
- [ ] **Step 4: Scaffold frontend** — `npm create vite@latest frontend -- --template react`; add Recharts + react-router-dom; set `vite.config.js` `server.proxy` so `/api` → `http://localhost:8000`.
- [ ] **Step 5: Run test, verify it passes** — `pytest backend/tests/test_health.py -v` → PASS. Manually confirm `uvicorn` and `vite` both start.
- [ ] **Step 6: Commit** — `chore: scaffold FastAPI + Vite, Mongo + CORS + proxy`.

---

### Task 2: AI triage service (Mistral + fallback)

**Files:**
- Create: `backend/app/triage.py`
- Test: `backend/tests/test_triage.py`

**Interfaces:**
- Produces: `async def triage(description: str) -> Triage` where `Triage` is a pydantic model `{category: str, department: str, urgency: Literal["Critical","High","Low"], summary: str}`. Also exports `CATEGORIES: dict[str, str]` (category → department) as the fixed taxonomy.

- [ ] **Step 1: Write failing tests** in `test_triage.py` (Mistral client mocked):
  - `test_triage_parses_valid_json`: mock returns valid JSON → fields mapped correctly, urgency in the allowed set.
  - `test_triage_unknown_category_coerced`: mock returns `category="Aliens"` → result category is `General`.
  - `test_triage_malformed_response_falls_back`: mock raises / returns non-JSON → returns fallback (`General`/`Low`, summary = first 120 chars).
- [ ] **Step 2: Run tests, verify they fail** — `pytest backend/tests/test_triage.py -v` → FAIL.
- [ ] **Step 3: Implement `triage()`** — build a prompt that embeds `CATEGORIES` and asks for strict JSON; call Mistral `chat.complete` with `response_format={"type":"json_object"}`, model `mistral-small-latest`; parse, validate against taxonomy (coerce unknowns), validate urgency; wrap the whole call in try/except → fallback. Define `CATEGORIES` with a civic list (Water Supply, Roads & Potholes, Electricity, Sanitation/Waste, Street Lighting, Drainage/Sewage, Public Health, Parks, Noise/Nuisance, Other).
- [ ] **Step 4: Run tests, verify they pass** — → PASS.
- [ ] **Step 5: Commit** — `feat: Mistral triage service with taxonomy coercion + fallback`.

---

### Task 3: Complaints API (create / list / get / update)

**Files:**
- Create: `backend/app/models.py`, `backend/app/routes/complaints.py`
- Modify: `backend/app/main.py` (include router)
- Test: `backend/tests/test_complaints.py`

**Interfaces:**
- Consumes: `triage()` from Task 2; `get_db()` from Task 1.
- Produces routes (mounted under `/api`):
  - `POST /api/complaints` body `{description, location, photoUrl?}` → runs `triage()`, generates `ticketId`, inserts, returns the full complaint doc (incl. AI fields, `status="New"`, `createdAt`).
  - `GET /api/complaints` optional query `status`, `urgency`, `category` → list, newest first.
  - `GET /api/complaints/{ticketId}` → one doc or `404`.
  - `PATCH /api/complaints/{ticketId}` body `{status}` → updates status or `404`; invalid status → `422`.
- Produces pydantic models `ComplaintIn`, `ComplaintOut`, `StatusUpdate` (status as `Literal["New","In Progress","Resolved"]`).

- [ ] **Step 1: Write failing tests** (FastAPI `TestClient`, `triage` mocked, `mongomock-motor` DB):
  - `test_create_returns_ticket_and_ai_fields`: POST → `200`, response has `ticketId` matching `^CV-\d{4}$`, category/urgency populated, `status=="New"`.
  - `test_list_filters_by_status`: seed two, `GET ?status=New` returns only matching.
  - `test_get_unknown_ticket_404`.
  - `test_patch_updates_status` and `test_patch_invalid_status_422`.
- [ ] **Step 2: Run tests, verify they fail** → FAIL.
- [ ] **Step 3: Implement models + router**, wire into `main.py`. `ticketId` = `CV-` + 4 random digits with a uniqueness retry.
- [ ] **Step 4: Run tests, verify they pass** → PASS.
- [ ] **Step 5: Commit** — `feat: complaints CRUD API with AI triage on create`.

---

### Task 4: Stats endpoint + seed script

**Files:**
- Create: `backend/app/routes/stats.py`, `backend/app/seed.py`
- Modify: `backend/app/main.py` (include stats router)
- Test: `backend/tests/test_stats.py`

**Interfaces:**
- Produces: `GET /api/stats` → `{total, byStatus: {...}, byCategory: {...}, criticalOpen: int}`. On empty DB → all zeros/empty maps, `200`.
- Produces: `python -m app.seed` inserting ~15 realistic complaints spanning categories/urgencies/statuses (with pre-set AI fields so seeding needs no Mistral calls).

- [ ] **Step 1: Write failing tests** in `test_stats.py`:
  - `test_stats_empty_returns_zeros`: no docs → `total==0`, `criticalOpen==0`.
  - `test_stats_aggregates`: seed a known mix → counts match.
- [ ] **Step 2: Run tests, verify they fail** → FAIL.
- [ ] **Step 3: Implement** aggregation (Mongo `$group` or in-process) + seed script.
- [ ] **Step 4: Run tests, verify they pass** → PASS.
- [ ] **Step 5: Commit** — `feat: stats aggregation endpoint + seed data`.

---

### Task 5: Citizen frontend — landing, submit, confirmation, track

**Files:**
- Create: `frontend/src/api/client.js`, `frontend/src/App.jsx` (router), `frontend/src/pages/{Landing,Submit,Confirmation,Track}.jsx`, shared `frontend/src/components/{UrgencyBadge,Field}.jsx`
- Test: manual (see testing note)

**Interfaces:**
- Consumes: `POST /api/complaints`, `GET /api/complaints/{ticketId}`.
- `client.js` exports `createComplaint(body)`, `getComplaint(ticketId)`, `listComplaints(filters)`, `getStats()`, `updateStatus(ticketId, status)`.

- [ ] **Step 1: Build `client.js`** (fetch wrappers over `/api`) and the router in `App.jsx` (`/`, `/submit`, `/track`, `/admin`).
- [ ] **Step 2: Build Landing** — hero + "Report an Issue" → `/submit`, "Track my complaint" → `/track`.
- [ ] **Step 3: Build Submit** — description/location/optional photo URL; on submit call `createComplaint`, navigate to Confirmation with the returned doc.
- [ ] **Step 4: Build Confirmation** — show `ticketId` prominently + "How we categorized it" (category/department/urgency badge/summary).
- [ ] **Step 5: Build Track** — input ticketId → `getComplaint` → show status + AI tags + a simple status timeline.
- [ ] **Step 6: Manually verify** the full citizen flow end-to-end against a running backend; **Commit** — `feat: citizen flow (submit, confirmation, track)`.

---

### Task 6: Admin dashboard

**Files:**
- Create: `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/components/{KpiRow,ComplaintTable,CategoryChart}.jsx`
- Test: manual

**Interfaces:**
- Consumes: `listComplaints(filters)`, `getStats()`, `updateStatus(ticketId, status)`.

- [ ] **Step 1: KPI row** — total, critical-open, resolved, from `getStats()`.
- [ ] **Step 2: Complaint table** — columns: ticketId, summary, category, department, urgency badge, status; filter controls for status/urgency/category.
- [ ] **Step 3: Status control** — change a complaint's status inline → `updateStatus` → refetch.
- [ ] **Step 4: Charts** — Recharts: complaints by category (bar) + by status (donut/pie).
- [ ] **Step 5: Manually verify** dashboard against seeded data; **Commit** — `feat: admin dashboard with analytics`.

---

### Task 7: Seed, polish, demo rehearsal

**Files:**
- Modify: styling across pages; `backend/app/seed.py` content if needed
- Test: full manual run-through

- [ ] **Step 1: Run seed** (`python -m app.seed`) so the dashboard is populated.
- [ ] **Step 2: Polish** — loading/empty states, urgency colors, consistent government-credible theme, responsive enough for a projector.
- [ ] **Step 3: Rehearse the demo** — the magic arc: judge pastes a messy complaint → AI triage on Confirmation → it appears on the admin dashboard → change status → (optional) see it on Track. Time it to ~90s.
- [ ] **Step 4: (Optional) Deploy** — frontend (Vercel/Netlify), backend (Render/Railway), Mongo Atlas; or run locally. Decide based on remaining time.
- [ ] **Step 5: Commit** — `chore: seed, polish, demo-ready`.

---

## Testing note

Backend tasks (1–4) are test-driven with pytest — they hold the demo-critical logic (triage parsing/fallback, API correctness, stats). Frontend tasks (5–6) are manually verified against the demo script rather than unit-tested, a deliberate time trade for the 10-hour budget. The five Review Focus items are all pinned to backend tests.

## Stretch (only if ahead — from `docs/features.md` Tier 0)

- **Tamil / multilingual intake** — the triage prompt already handles non-English input; add a one-line note on the form and verify a Tamil complaint triages correctly. ~30 min, high local (NIRAL) payoff.
- **AI auto-acknowledgement** message on Confirmation.
