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
FILES: <created/modified/deleted paths>
VERIFIED: <command> → <actual result>
CONTRACT CHANGES NEEDED: <none | what + why>
OUT-OF-LANE ISSUES SEEN: <none | file + problem — not fixed>
NOT DONE / BLOCKED: <none | what>
```

## Commit rules (coordinator)

- One commit per lane per phase, with path-scoped `git add`.
- Conventional Commits: `feature:`, `fix:`, `chore:`, `refactor:`, `docs:`.
- **No co-author or AI attribution lines** (user instruction).
- Tests are deferred for now (user instruction). Do not write new tests until
  the user asks. Existing tests may only get import-path fixes when modules move.

---

## CityVoice roster

Spec: `docs/design.md` · Plan: `docs/superpowers/plans/2026-12-03-cityvoice.md`
Backend architecture (written by the backend lane): `docs/backend-architecture.md`

| Lane | Agent | Owns (exclusive) | Stops at |
|------|-------|------------------|----------|
| **backend** | backend-agent | everything under `backend/` (except `.venv/`), plus `docs/backend-architecture.md`. May edit only the import lines of the existing `backend/tests/*.py`. | Layered API v1 + outbox (transactional write, relay, handlers, worker entrypoint) + seed. App imports cleanly; existing tests still pass. |
| **citizen-ui** | citizen-agent | `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/index.css`, `frontend/src/App.css`, `frontend/src/pages/{Landing,Submit,Confirmation,Track}.jsx`, `frontend/src/components/*.jsx` + their CSS (NOT `components/admin/`) | Routing + 4 citizen pages build; `/admin` renders `AdminDashboard`. |
| **admin-ui** | admin-agent | `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/pages/AdminDashboard.css`, `frontend/src/components/admin/**` | KPI row, filters, paginated table + inline status change (transition-aware), 2 charts; builds. |

**Contract files (coordinator-owned, read-only for workers):**
- `frontend/src/api/client.js`: `createComplaint`, `getComplaint`, `listComplaints`, `getStats`, `updateStatus`
- `frontend/src/api/constants.js`: `STATUSES`, `STATUS_TRANSITIONS`, `URGENCIES`, `CATEGORIES`, `PAGE_SIZE`
- `frontend/src/styles/tokens.css`: CSS variables

**API contract v1 (backend must match exactly, frontend relies on it):**
- `POST /api/v1/complaints` `{description, location, photoUrl?}` → `201` Complaint
- `GET /api/v1/complaints?status=&urgency=&category=&limit=&offset=` → `{items: Complaint[], total, limit, offset}` (newest first; limit default 20, max 100)
- `GET /api/v1/complaints/{ticketId}` → Complaint | `404`
- `PATCH /api/v1/complaints/{ticketId}` `{status}` → Complaint | `404` | `409` (transition not allowed) | `422`
- `GET /api/v1/stats` → `{total, byStatus:{New,"In Progress",Resolved}, byCategory:{...}, criticalOpen}`
- `GET /health` (liveness) · `GET /api/v1/health/ready` (pings the DB)
- Complaint = `{ticketId, description, location, photoUrl, category, department, urgency, aiSummary, status, statusHistory:[{status, at}], createdAt, updatedAt}`
- Errors = `{detail: string, code: string}` (422 keeps the FastAPI default)
- Status transitions: New→{In Progress, Resolved}, In Progress→{Resolved}, Resolved→{In Progress}

### Wave 1b — Google sign-in (spec: `docs/design.md` §14)

| Lane | Agent | Owns (exclusive) | Stops at |
|------|-------|------------------|----------|
| **backend-auth** | backend-auth-agent | everything under `backend/` (except `.venv/`) + `docs/backend-architecture.md` (add an Auth section) | Auth endpoints + authz on complaint routes + users collection; app imports; existing tests pass |
| **frontend-auth** | frontend-auth-agent | `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/components/Layout.{jsx,css}`, `frontend/src/components/auth/**`, `frontend/src/pages/{Login,MyComplaints}.{jsx,css}`, `frontend/src/pages/{Confirmation,Track}.jsx` (auth-related tweaks only) | Sign-in page, AuthProvider, guards, header user menu, My complaints page; build passes |

**Auth API contract (additions):**
- `GET /api/v1/auth/config` → `{googleClientId: string|null, devLoginEnabled: bool}` (public)
- `POST /api/v1/auth/google` `{credential}` → `200` User + sets `cv_session` cookie | `401` `INVALID_GOOGLE_TOKEN` | `503` `AUTH_NOT_CONFIGURED` (no client ID)
- `POST /api/v1/auth/dev-login` `{email, name?}` → `200` User + cookie, only when `AUTH_DEV_LOGIN=true`, otherwise `404`
- `GET /api/v1/auth/me` → User | `401` `NOT_AUTHENTICATED`
- `POST /api/v1/auth/logout` → `204`, clears the cookie
- `GET /api/v1/me/complaints?limit=&offset=` → Page<Complaint> (the caller's own, newest first)
- User = `{id, email, name, picture, role: "citizen"|"admin"}`
- Authorization: `POST /complaints` needs sign-in (`401`). `GET /complaints/{id}` is for the owner or an admin; anyone else gets `404`. `GET /complaints`, `PATCH`, and `/stats` are admin-only (`401` when signed out, `403` `FORBIDDEN` for citizens). `/health` and `/api/v1/health/ready` stay public.
- New frontend client fns: `getAuthConfig`, `signInWithGoogle`, `devLogin`, `getMe`, `logout`, `listMyComplaints`

**Verification commands**
- backend (from `backend/`): `.venv\Scripts\python.exe -c "from app.main import app; print(sorted({r.path for r in app.routes}))"` and `.venv\Scripts\python.exe -m pytest -q`
- frontend: `npx vite build --outDir dist-<lane> --emptyOutDir`, then delete that folder. Use a separate folder per lane so parallel builds don't collide.

**Wave order**
1. Wave 1 (parallel): backend · citizen-ui · admin-ui
2. Wave 2 (coordinator): integration (seed data, run both servers, full build), then polish
3. Later (on request): tests for services, repositories, outbox relay, and API
