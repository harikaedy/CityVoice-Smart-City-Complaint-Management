# CityVoice — Smart City Complaint Management

> Report a civic issue in your own words, in Tamil or English, and AI sends it to the right department in seconds.

CityVoice is a public complaint platform for cities. Citizens describe a problem the way they'd tell a neighbour. Mistral AI then **triages it instantly**: it picks the category, routes the complaint to the owning department, scores urgency, and writes a one-line summary. Officers work from a live dashboard with KPIs, analytics, and a status workflow.

Built for **NIRAL Hackathon 2026**, problem statement **N-SG-12 (Smart Public Complaint Management)**.

---

## Why

City complaint desks are slow because people sort thousands of tickets by hand. CityVoice removes the sorting step. A complaint like *"sewage overflowing near the school for 3 days, kids walking through it"* comes out as **Drainage & Sewage → Public Health Department → 🔴 Critical** with no human involved.

## Features

**For citizens**
- 🔐 **Google sign-in**, with no passwords to remember
- 📝 Plain-language complaint form (Tamil or English), with live validation
- 🤖 **Instant AI triage** on the confirmation screen: category, department, urgency, summary
- 🎫 Ticket ID (`CV-1016`, …) and a **status timeline** (New → In Progress → Resolved)
- 📋 *My complaints*: every complaint you've filed, with live status

**For officers (admins)**
- 📊 Live dashboard with KPIs (total, critical & open, in progress, resolved) that auto-refreshes every 10 s
- 📈 Charts by category and by status (click a bar or slice to filter)
- 🔎 Filter by status, urgency, or category, with a paginated table
- ✅ Inline status changes that only offer the allowed moves (New → In Progress → Resolved, plus reopen)

**Under the hood**
- 🧱 Layered FastAPI backend: `api/v1 → services → repositories`, with pydantic schemas at every boundary
- 📬 **Transactional outbox**: every state change and its domain event commit in one MongoDB transaction, and a lease-based relay delivers events to idempotent handlers (audit log, notifications) with retries and a dead-letter state
- 🛡️ Owner-scoped access. Citizens can't see each other's complaints, and admins come from an email allowlist.
- 🧯 AI fail-safe: if Mistral is slow or down, the complaint is still saved and falls back to *General / Low*

## Architecture

```mermaid
flowchart LR
    Citizen[Citizen browser] -- Google sign-in --> GIS[Google Identity Services]
    Citizen -- /api/v1 --> Proxy[Vite dev server :5173]
    Officer[Officer browser] -- /api/v1 --> Proxy
    Proxy --> API[FastAPI :8001]
    API -- verify ID token --> GIS
    API -- triage --> Mistral[Mistral AI]
    API -- "one transaction: complaint + outbox event" --> DB[(MongoDB Atlas)]
    Relay[Outbox relay / workers] -- claim + dispatch --> DB
    Relay --> Handlers[Audit log · Notifications]
```

- **Create a complaint:** AI triage and the atomic ticket counter run *outside* the transaction (they're slow or hot). Then the complaint and its `complaint.created` event are written together in one transaction.
- **Change a status:** the transition is validated, a compare-and-set update runs on `status` and `version`, and the `complaint.status_changed` event is written in the same transaction.
- **Scaling:** the API is stateless. You can run several `python -m app.outbox.worker` processes, and leases keep them from double-processing.

Full write-up: [`docs/backend-architecture.md`](docs/backend-architecture.md)

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19 + Vite, React Router, Recharts, plain CSS with design tokens |
| Backend | FastAPI, Pydantic v2, Motor (async MongoDB) |
| Database | MongoDB Atlas (replica set, so multi-document transactions work) |
| AI | Mistral API (`mistral-small-latest`, JSON mode) |
| Auth | Google Identity Services, with ID-token verification on the server and an httpOnly JWT session cookie |

## Project structure

```
backend/
  app/
    api/v1/          # routes: complaints, me, stats, auth, health
    services/        # business logic: complaints, stats, triage, auth
    repositories/    # the only code that talks to MongoDB
    schemas/         # pydantic request/response/document/event models
    domain/          # enums, taxonomy, status-transition rules
    outbox/          # unit of work, relay, handlers, standalone worker
    core/            # config, database, errors, security, logging
    seed.py          # 15 realistic demo complaints
frontend/
  src/
    api/             # API client + shared constants
    pages/           # Landing, Login, Submit, Confirmation, Track, MyComplaints, AdminDashboard
    components/      # layout, badges, timeline, auth, admin dashboard widgets
docs/                # design, feature backlog, architecture, implementation plan
```

## Getting started

### Prerequisites
- Python **3.12+** and Node.js **20.19+** (22 LTS recommended)
- A **MongoDB Atlas** cluster (the free tier works and is a replica set, so transactions work)
- A **Mistral API key** with an active plan ([console.mistral.ai](https://console.mistral.ai))
- A **Google OAuth Client ID** (Web application) with `http://localhost:5173` as an authorized JavaScript origin

### 1. Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # then fill in the values below
python -m app.seed                # optional: load 15 demo complaints
uvicorn app.main:app --reload --port 8001
```

API docs: http://localhost:8001/docs · Health: http://localhost:8001/health

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

The dev server proxies `/api/*` to `http://localhost:8001`. To change that, set `VITE_API_PROXY_TARGET` in `frontend/.env.local`.

### Environment variables (`backend/.env`)

| Variable | Required | Description |
|----------|:---:|-------------|
| `MONGODB_URI` | ✅ | Atlas connection string |
| `DB_NAME` |  | Database name (default `cityvoice`) |
| `MISTRAL_API_KEY` | ✅ | Mistral key. Without it, triage falls back to *General / Low*. |
| `GOOGLE_CLIENT_ID` | ✅ | OAuth Web client ID (served to the frontend through `/api/v1/auth/config`) |
| `ADMIN_EMAILS` | ✅ | Comma-separated emails that get the admin role at login |
| `SESSION_SECRET` | ✅ | Long random string used to sign session tokens |
| `COOKIE_SECURE` |  | `true` in production (HTTPS) |
| `AUTH_DEV_LOGIN` |  | Demo-only email sign-in. **Never enable in production.** |

See [`backend/.env.example`](backend/.env.example) for the outbox and tuning options.

## API overview (`/api/v1`)

| Method & path | Access | Purpose |
|---------------|--------|---------|
| `GET /auth/config` | public | Google client ID, dev-login flag |
| `POST /auth/google` | public | Exchange a Google ID token for a session cookie |
| `GET /auth/me` · `POST /auth/logout` | signed in | Current user · sign out |
| `POST /complaints` | signed in | Submit a complaint (AI-triaged) |
| `GET /me/complaints` | signed in | Your own complaints |
| `GET /complaints/{ticketId}` | owner or admin | Track one complaint |
| `GET /complaints` | admin | Filter and paginate all complaints |
| `PATCH /complaints/{ticketId}` | admin | Change status (`409` if the move isn't allowed) |
| `GET /stats` | admin | Dashboard KPIs and chart data |

## Demo flow (90 seconds)

1. **Citizen** signs in with Google, opens **Report an issue**, and types a messy complaint (try the Tamil example).
2. The confirmation screen shows the **AI triage**: category, routed department, urgency, and summary.
3. **Officer** (an admin account) opens the dashboard. The new complaint appears on the next auto-refresh, highlighted.
4. The officer moves it to **In Progress → Resolved**.
5. The citizen opens **Track** and sees the timeline update.

## Documentation

- [`docs/design.md`](docs/design.md): product design, scope, and auth design
- [`docs/backend-architecture.md`](docs/backend-architecture.md): layers, outbox, scaling
- [`docs/features.md`](docs/features.md): feature backlog and roadmap (map heatmap, duplicate clustering, WhatsApp intake, …)

## Roadmap

Duplicate-complaint clustering · map heatmap · SLA timers with breach alerts · SMS/WhatsApp notifications through the outbox · photo analysis · public transparency portal. See [`docs/features.md`](docs/features.md).
