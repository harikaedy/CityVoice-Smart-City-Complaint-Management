---
name: squad-coordination
description: Coordinate several parallel agents on one codebase — who owns which files, how far each agent goes, the shared contracts they build against, and how the coordinator verifies and commits each phase. Use when the user says "use multiple agents", "split this across agents", "parallelize the build", "squad", or asks which agent handles which part. Tuned for the CityVoice hackathon (React + FastAPI + MongoDB + Mistral) but the protocol is general.
---

# Squad Coordination

One **coordinator** (the main session) and several **worker agents**. Workers
build; the coordinator writes the plan, sets up the shared contracts, checks the
work, and makes the commits.

## The five rules

1. **Exclusive file ownership.** Every file belongs to exactly one agent. A
   worker creates and edits only files on its list. If it needs a change
   somewhere else, it says so in its handoff and does **not** make the edit.
2. **Contracts before work.** Anything two agents share (API shapes, client
   functions, constants, design tokens) is written by the coordinator **before**
   the workers start. Workers consume contract files and never edit them.
3. **Workers never touch git.** No `git add`, `commit`, `checkout`, `stash`, or
   `reset`. The coordinator commits each phase, using `git add <owned paths>`,
   once that worker's handoff has been checked.
4. **A clear stopping point.** Each brief says exactly what "done" means and
   what is out of scope. A worker stops there, even if it could do more.
5. **Report what was actually checked.** The handoff lists the files changed,
   the commands that were run with their real output, and anything left
   unfinished or blocked. Never "should work".

## Coordinator workflow

1. **Split the work** into lanes with no shared files (see the roster below).
2. **Write the contract files** (shared modules, constants, tokens, stubs for
   files that another lane imports).
3. **Dispatch all independent lanes in ONE message** (parallel background
   agents). Each brief contains: goal, owned files, contract files (read-only),
   done criteria, out of scope, the verification command, and the handoff format.
4. **As each handoff arrives:** read the diff for that lane's paths, run its
   verification command yourself, then commit only that lane's paths with a
   Conventional Commit message.
5. **Resolve cross-lane requests.** If a worker asks for a change outside its
   lane, the coordinator makes it, or sends it to the owner with SendMessage.
6. **Integration pass** once all the lanes are in: run full build and smoke
   checks, then fix any seams.

## Handoff format (every worker returns this)

```
LANE: <name>
FILES: <created/modified paths>
VERIFIED: <command> → <actual result>
CONTRACT CHANGES NEEDED: <none | what + why>
OUT-OF-LANE ISSUES SEEN: <none | file + problem — not fixed>
NOT DONE / BLOCKED: <none | what>
```

## Commit rules (coordinator)

- One commit per lane per phase, with path-scoped `git add`.
- Conventional Commits: `feature:`, `fix:`, `chore:`, `refactor:`, `docs:`.
- **No co-author or AI attribution lines** (user instruction).
- Tests are deferred for now (user instruction). Do not write or run tests
  until the user asks for them.

---

## CityVoice roster

Spec: `docs/design.md` · Plan: `docs/superpowers/plans/2026-12-03-cityvoice.md`

Already done (coordinator): scaffold, Mongo client (`backend/app/db.py`),
config, CORS, Vite proxy, `backend/app/triage.py`.

| Lane | Agent | Owns (exclusive) | Stops at |
|------|-------|------------------|----------|
| **backend** | backend-agent | `backend/app/models.py`, `backend/app/routes/**`, `backend/app/seed.py`, `backend/app/main.py` (router wiring only) | All 5 endpoints + seed script import cleanly; app boots. No tests. |
| **citizen-ui** | citizen-agent | `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/index.css`, `frontend/src/App.css`, `frontend/src/pages/{Landing,Submit,Confirmation,Track}.jsx`, `frontend/src/components/{UrgencyBadge,StatusBadge,Field,Layout}.jsx` + their CSS | Routing + the 4 citizen pages build; the `/admin` route renders `AdminDashboard`. |
| **admin-ui** | admin-agent | `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/components/admin/**`, `frontend/src/pages/AdminDashboard.css` | Dashboard with KPI row, filters, table + inline status change, 2 charts; builds. |

**Contract files (coordinator-owned, read-only for workers):**
- `frontend/src/api/client.js`: `createComplaint`, `getComplaint`,
  `listComplaints`, `getStats`, `updateStatus`
- `frontend/src/api/constants.js`: `STATUSES`, `URGENCIES`, `CATEGORIES`
- `frontend/src/styles/tokens.css`: CSS variables (colors, radius, spacing)
- `backend/app/triage.py`, `backend/app/db.py`, `backend/app/config.py`

**API contract (backend must match exactly, frontend relies on it):**
- `POST /api/complaints` `{description, location, photoUrl?}` → Complaint
- `GET /api/complaints?status=&urgency=&category=` → Complaint[] (newest first)
- `GET /api/complaints/{ticketId}` → Complaint | 404
- `PATCH /api/complaints/{ticketId}` `{status}` → Complaint | 404 | 422
- `GET /api/stats` → `{total, byStatus:{New,"In Progress",Resolved}, byCategory:{...}, criticalOpen}`
- Complaint = `{ticketId, description, location, photoUrl, category, department, urgency, aiSummary, status, createdAt}`

**Verification commands**
- backend: `backend\.venv\Scripts\python.exe -c "from app.main import app; print([r.path for r in app.routes])"` (run from `backend/`)
- frontend: `npx vite build --outDir dist-<lane> --emptyOutDir`, then delete that folder. Use a separate folder per lane so parallel builds don't collide.

**Wave order**
1. Wave 1 (parallel): backend · citizen-ui · admin-ui
2. Wave 2 (coordinator): integration (seed data, run both servers, full build), then polish
3. Later (on request): tests for the backend endpoints
