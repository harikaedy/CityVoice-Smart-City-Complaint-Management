# What happens when a citizen posts a complaint

End-to-end flow of `POST /api/v1/complaints`, from the citizen's keyboard to the officer's dashboard.

> The idempotency key, draft auto-save and deferred re-triage steps come from the
> `feature/resilient-complaint-intake` branch (PR pending into `feature/cityvoice`).

Related: [`backend-architecture.md`](./backend-architecture.md) · [`fault-tolerance.md`](./fault-tolerance.md)

---

## 1. The big picture

```mermaid
sequenceDiagram
    autonumber
    actor C as Citizen
    participant UI as React (Submit page)
    participant VP as Vite dev server :5173
    participant API as FastAPI :8001
    participant SVC as ComplaintService
    participant AI as Mistral AI
    participant DB as MongoDB Atlas
    participant R as Outbox relay
    actor O as Officer (dashboard)

    C->>UI: Type description + location
    UI->>UI: Auto-save draft to sessionStorage (400 ms debounce)
    C->>UI: Click "Submit"
    UI->>UI: Validate fields, pick Idempotency-Key (reuse it if same content)
    UI->>VP: POST /api/v1/complaints (cookie cv_session, Idempotency-Key)
    VP->>API: forward /api/* (same request)
    API->>API: Read cookie, verify JWT (HS256), load user, else 401
    API->>API: Validate header + body (pydantic), else 422
    API->>SVC: create(data, owner, key)
    SVC->>DB: Look up (ownerId, key) in idempotency_keys
    alt key seen before, same body
        DB-->>SVC: record -> original ticket
        SVC-->>API: original complaint (replayed)
        API-->>UI: 200 + Idempotent-Replayed: true
    else key seen before, different body
        SVC-->>API: IdempotencyKeyReused
        API-->>UI: 409 IDEMPOTENCY_KEY_REUSED
    else new submission
        SVC->>AI: triage(description), 8 s timeout, in a worker thread
        alt AI answers
            AI-->>SVC: {category, urgency, summary}, validated against taxonomy
        else timeout / error / 402
            SVC->>SVC: fallback: General / Low, triage.pending = true
        end
        SVC->>DB: counters $inc, ticket CV-1023 (outside the transaction)
        SVC->>DB: BEGIN TRANSACTION (majority)
        SVC->>DB: insert idempotency record (if key)
        SVC->>DB: insert complaint (status New, version 1, owner, triage)
        SVC->>DB: insert outbox: complaint.created (+ complaint.triage_requested if fallback)
        SVC->>DB: COMMIT, all or nothing
        SVC-->>API: new complaint
        API-->>UI: 201 Complaint (camelCase, no owner fields)
    end
    UI->>UI: Clear draft, go to /confirmation
    UI-->>C: Ticket ID + "How our AI categorized it" (or "AI triage pending")

    Note over R,DB: Asynchronous, about 1 s later
    R->>DB: Claim pending events with a 30 s lease
    R->>DB: complaint.created: audit_log upsert (by eventId), notification stub
    R->>AI: complaint.triage_requested: retry triage
    R->>DB: AI ok: set category (compare-and-set), pending = false
    R->>DB: Mark event processed

    O->>API: Dashboard auto-refresh every 10 s: GET /complaints + /stats
    API-->>O: New row appears (highlighted), KPIs and charts update
```

---

## 2. Step by step

### A. In the browser (React)

| # | Step | Code | Notes |
|---|------|------|-------|
| 1 | Route guard | `RequireAuth` | Not signed in → `/login?next=/submit` |
| 2 | Draft auto-save | `useSubmitDraft` | `sessionStorage['cv:submit-draft']`, survives reload and re-sign-in |
| 3 | Client validation | `Submit.jsx` | description 10–2000 chars, location 2–200, photo URL http(s) |
| 4 | Idempotency key | `keyFor(body)` | Same content → same key (retry-safe); new content → new `crypto.randomUUID()` |
| 5 | Send request | `createComplaint(body, {idempotencyKey})` | `POST /api/v1/complaints`, cookie sent automatically (same origin); UI shows "AI is triaging your complaint…", 25 s client timeout |

### B. Through the dev server

| # | Step | Notes |
|---|------|-------|
| 6 | Vite proxy | The browser only ever talks to `:5173`; Vite forwards `/api/*` to `http://localhost:8001` (`VITE_API_PROXY_TARGET`). In production, a reverse proxy does this. |

### C. In the API (FastAPI)

| # | Step | Code | Fails with |
|---|------|------|------------|
| 7 | Authenticate | `get_current_user` reads `cv_session`, `decode_session_token` (HS256 pinned), loads user | `401 NOT_AUTHENTICATED` |
| 8 | Validate key header | `get_idempotency_key` (8–128 chars, `[A-Za-z0-9_-]`) | `422 INVALID_IDEMPOTENCY_KEY` |
| 9 | Validate body | `ComplaintCreate` (pydantic) | `422` (FastAPI default shape) |
| 10 | Call the service | `ComplaintService.create(data, owner, key)`; the route holds no business logic | — |

### D. In the service: `ComplaintService.create`

| # | Step | Inside the transaction? | Why |
|---|------|:---:|-----|
| 11 | **Replay check**: `sha256(body)`, look up `(ownerId, key)` | no | A retry returns the original **before** spending an AI call or a ticket number |
| 12 | **AI triage**: `triage(description)` → Mistral `mistral-small-latest`, JSON mode, 8 s timeout, run in a thread | no | Slow external call kept out of the transaction |
| 13 | Validate the AI output: category must be in the fixed taxonomy; department is derived from the category; urgency ∈ {Critical, High, Low} | — | Demo-safe and consistent routing |
| 14 | On failure: **fallback** `General / Low`, `triage = {source: fallback, pending: true}` | — | Submission never fails because of AI |
| 15 | **Ticket number**: atomic `$inc` on `counters` → `CV-1023` | no | Hot document; gaps are fine |
| 16 | **Unit of work** (`with_transaction`, majority read/write concern, retries transient errors): | **yes** | All or nothing |
|  | ① insert `idempotency_keys` record (if a key was sent) |  | Concurrent retry → duplicate key → replay the original |
|  | ② insert `complaints` doc: `status New`, `statusHistory [New]`, `version 1`, owner, `triage` |  | |
|  | ③ insert `outbox` event `complaint.created` |  | Downstream side effects |
|  | ④ + `complaint.triage_requested` (only on fallback, `maxAttempts 20`) |  | Self-healing triage |
| 17 | Return `201` with the Complaint (camelCase; `ownerId`/`ownerEmail` never exposed) | — | |

### E. Back in the browser

| # | Step |
|---|------|
| 18 | Clear the draft, `navigate('/confirmation', {state: {complaint}})` |
| 19 | Show the ticket ID (with copy button) + **"How our AI categorized it"**: category, routed department, urgency badge, AI summary. If `triage.pending`: an **"AI triage pending"** badge and explanation |

### F. Afterwards: the outbox relay (asynchronous)

```mermaid
flowchart LR
    P[pending] -->|claim with 30 s lease| W[processing]
    W -->|all handlers OK| D[processed<br/>TTL cleanup after 7 days]
    W -->|handler error| B[pending again<br/>retry in min 2^n, 300 s]
    B --> W
    W -->|attempts exhausted| X[dead<br/>needs replay]
    W -.->|worker crashed: lease expires| P
```

| Event | Handlers | Effect |
|-------|----------|--------|
| `complaint.created` | `AuditLogHandler`, `NotificationHandler` | Idempotent `audit_log` row (unique `eventId`); notification stub (future SMS/WhatsApp/email) |
| `complaint.triage_requested` | `RetriageHandler` | Retries Mistral. Success → compare-and-set category/department/urgency/summary, `pending: false`; never touches status. Still failing → retry with backoff; on the final attempt it settles as fallback. |

### G. Who sees it next

| Who | How |
|-----|-----|
| Officer | Dashboard auto-refreshes every 10 s → the new row is highlighted, and KPIs and charts update |
| Citizen | **My complaints** lists it; **Track** shows the status timeline and, while `triage.pending`, re-checks every 15 s until the real category arrives |

---

## 3. What gets written to MongoDB (one transaction)

```jsonc
// idempotency_keys  (only when the client sent Idempotency-Key; TTL 24 h)
{ "ownerId": "…", "key": "3f1c…", "requestHash": "sha256…", "ticketId": "CV-1023", "createdAt": "…" }

// complaints
{ "ticketId": "CV-1023", "description": "Sewage overflowing near the school…", "location": "Jones Road, Saidapet",
  "category": "Drainage & Sewage", "department": "Public Health Department", "urgency": "Critical",
  "aiSummary": "Sewage overflow near school, 3 days, child safety risk",
  "status": "New", "statusHistory": [{ "status": "New", "at": "…" }], "version": 1,
  "triage": { "source": "ai", "pending": false, "attempts": 0, "updatedAt": "…" },
  "ownerId": "…", "ownerEmail": "…", "createdAt": "…", "updatedAt": "…" }

// outbox
{ "eventId": "uuid", "type": "complaint.created", "aggregateId": "CV-1023", "payload": { … },
  "status": "pending", "attempts": 0, "maxAttempts": 8, "nextAttemptAt": "…", "createdAt": "…" }
```

---

## 4. Every way it can end

| Situation | HTTP | What the citizen sees | Data |
|-----------|------|-----------------------|------|
| Normal, AI answered | `201` | Confirmation with the AI category | complaint + `complaint.created` |
| Normal, AI down / slow / out of credit | `201` | Confirmation with "AI triage pending" | complaint (fallback) + `created` + `triage_requested` |
| Retry of the same submission | `200` + `Idempotent-Replayed` | Same confirmation, same ticket | nothing new |
| Same key, different text | `409 IDEMPOTENCY_KEY_REUSED` | "Please submit again" (new key) | nothing |
| Not signed in / session expired | `401` | "Your sign-in has expired. Your draft is saved." | nothing |
| Invalid input / bad key | `422` | Inline field errors | nothing |
| Database unreachable | `5xx` | "Something went wrong on our side", draft kept, retry safe | nothing (transaction never committed) |
| Network drop after the server committed | (no response) | Error, draft kept → **retry returns the original** (`200` replay) | exactly one complaint |

## 5. Typical timing

| Segment | Time |
|---------|------|
| Auth + validation + replay lookup | ~10–30 ms |
| Mistral triage | ~0.5–2 s (capped at 8 s) |
| Counter + transaction (Atlas) | ~20–80 ms |
| **Total, as the citizen sees it** | **~1–2.5 s** |
| Outbox processing after commit | ~1 s (poll interval) |
| Dashboard shows it | ≤ 10 s (auto-refresh) |
