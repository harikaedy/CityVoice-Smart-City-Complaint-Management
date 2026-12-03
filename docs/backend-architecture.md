# CityVoice Backend Architecture

FastAPI + MongoDB (Motor) + Mistral. Layered, stateless API; every state change
publishes a domain event through a **transactional outbox**.

## Layers

```
HTTP ─▶ api/v1/*          routes: HTTP <-> schemas, no logic
          │  Depends(api/deps.py)       DI: db, unit of work, services
          ▼
        services/*        use cases: triage, transitions, unit-of-work boundaries
          │
          ├─▶ repositories/*   the ONLY code that touches Motor (all accept session=None)
          ├─▶ outbox/unit_of_work.py   one Mongo transaction per use case
          └─▶ services/triage_service.py ─▶ Mistral (thread + timeout, never raises)
        domain/*          enums, taxonomy (category→department), status rules
        schemas/*         pydantic v2 at every boundary (camelCase on wire + in Mongo)
        core/*            settings, Mongo lifecycle + indexes, errors, logging, clock,
                          security (session JWT + cookie)

outbox/relay.py ─▶ outbox/handlers.py (AuditLogHandler, NotificationHandler)
   runs in the API process or as `python -m app.outbox.worker`
```

Errors: `AppError` subclasses map to `{detail, code}`. Examples are `NOT_FOUND`
(404), `NOT_AUTHENTICATED` / `INVALID_GOOGLE_TOKEN` (401), `FORBIDDEN` (403),
`AUTH_NOT_CONFIGURED` (503), `INVALID_STATUS_TRANSITION` / `VERSION_CONFLICT` (409),
`DATABASE_UNAVAILABLE` (503) and `INTERNAL_ERROR` (500). A 422 keeps FastAPI's
default body.

## Request flows

**Create** (`POST /api/v1/complaints`):
1. `ComplaintCreate` validates the body.
2. `triage()` calls Mistral **outside** the transaction (8 s timeout). On any
   failure it falls back to General/Low.
3. `counters.next_sequence()` runs an atomic `$inc` **outside** the
   transaction, so this hot document never causes write conflicts. The
   resulting ticket is `CV-{n:04d}`, starting at CV-1016 (above the seed
   range). Gaps are acceptable.
4. `uow.run()` inserts the complaint and the `complaint.created` outbox
   event in **one transaction**.
5. The service returns `ComplaintRead` with status 201.

**Status change** (`PATCH /api/v1/complaints/{ticketId}`):
1. Load the complaint (404 if missing). If the optional `expectedVersion`
   doesn't match, return 409 `VERSION_CONFLICT`.
2. `can_transition()` checks the move against `STATUS_TRANSITIONS`. A
   disallowed move returns 409 `INVALID_STATUS_TRANSITION`.
3. `uow.run()` does a compare-and-set `update_status`. It filters on
   `ticketId` plus the validated `status` and `version`, then applies `$set`
   status/updatedAt, `$inc` version and `$push` statusHistory. The
   `complaint.status_changed` event is added in the same transaction. If the
   update matches nothing, a concurrent writer won and the API returns 409.

## Authentication & authorization

Google sign-in with an **httpOnly session cookie**; the frontend never holds a
token. Spec: `docs/design.md` §14.

```
GIS button ─▶ ID token ─▶ POST /api/v1/auth/google {credential}
  services/auth_service.py
    verify_oauth2_token(credential, Request(session=<pooled requests.Session>),
                        audience=GOOGLE_CLIENT_ID)       (asyncio.to_thread)
    require iss ∈ {accounts.google.com, https://accounts.google.com}, email_verified
    role = admin if email ∈ ADMIN_EMAILS else citizen    (domain/rules.role_for_email)
    repositories/user_repository.upsert_login            (keyed by googleSub)
  core/security.py
    HS256 JWT {sub: userId, email, role, iat, exp}  ─▶  Set-Cookie cv_session
      HttpOnly; SameSite=Lax; Path=/; Max-Age=SESSION_TTL_HOURS·3600; Secure=COOKIE_SECURE
```

**Endpoints** (`api/v1/auth.py`, `api/v1/me.py`)

| Endpoint | Result |
|----------|--------|
| `GET /auth/config` (public) | `{googleClientId, devLoginEnabled}` |
| `POST /auth/google {credential}` | User + cookie · 401 `INVALID_GOOGLE_TOKEN` · 503 `AUTH_NOT_CONFIGURED` |
| `POST /auth/dev-login {email, name?}` | User + cookie when `AUTH_DEV_LOGIN=true`, otherwise 404 (looks like no route) |
| `GET /auth/me` | User · 401 `NOT_AUTHENTICATED` |
| `POST /auth/logout` | 204, deletes the cookie with the same attributes |
| `GET /me/complaints?limit&offset` | Page of the caller's complaints, newest first |

User = `{id, email, name, picture, role}`; `id` is the `users._id` as a string.

**Users.** One document per person:
`{googleSub, email, name, picture, role, createdAt, lastLoginAt}`. Login
upserts by `googleSub` (dev login uses `googleSub = "dev:" + email`). The
role is **recomputed at every login**, so editing `ADMIN_EMAILS` takes effect
at the next sign-in. Emails are stored lower-case and are unique. If a
login's email already belongs to another `googleSub`, a Google-verified login
re-keys that user to the verified `googleSub`, while a dev login just signs
in as the existing user.

**Request auth** (`api/deps.py`)
- `get_current_user_optional`: reads the cookie, verifies the JWT (signature,
  `exp`, required claims), then loads the user by id. A missing, invalid or
  expired cookie, or an unknown user, gives `None`.
- `get_current_user`: 401 `NOT_AUTHENTICATED` when that is `None`.
- `require_admin`: 403 `FORBIDDEN` for non-admins.
- `CurrentUser` = `{id, email, name, picture, role}`.

**Authorization**

| Endpoint | Signed out | Citizen | Admin |
|----------|:---:|:---:|:---:|
| `POST /complaints` | 401 | yes (stores owner) | yes |
| `GET /me/complaints` | 401 | own | own |
| `GET /complaints/{id}` | 401 | own; others 404 | all |
| `GET /complaints`, `PATCH /complaints/{id}`, `GET /stats` | 401 | 403 | yes |
| `/health`, `/api/v1/health/ready`, `/auth/config` | public | public | public |

- The owner-or-admin check lives in `ComplaintService.get`, not in the route.
  A non-owner gets the **same 404 body** as a missing ticket, so sequential
  ticket IDs can't be probed for existence.
- Complaints store `ownerId` and `ownerEmail` as internal fields. They are not
  part of the Complaint response. Seeded complaints have `ownerId: null`, so
  only admins see them.
- The `complaint.created` outbox payload carries `ownerEmail` for a future
  "complaint received" email.

**Secrets and logging.** `SESSION_SECRET` signs the JWTs. If it is unset, a
random per-process secret is generated at startup with a warning: sessions
then reset on restart and aren't shared across processes, so always set it
when running more than one API process. The credential, the JWT and the
secret are never logged. Auth logs carry user ids only, and complaint logs
carry ticket ids and owner ids, never emails.

**CSRF.** `SameSite=Lax` plus a JSON-only API: cross-site form posts can't
send `application/json`, and Lax withholds the cookie from cross-site
subrequests. CORS keeps `allow_credentials=True` for the configured origins.

**Settings:** `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS` (comma-separated or JSON,
lower-cased), `SESSION_SECRET`, `SESSION_TTL_HOURS=8`,
`SESSION_COOKIE_NAME=cv_session`, `COOKIE_SECURE=false` (set it to true behind
HTTPS) and `AUTH_DEV_LOGIN=false` (demo only, never in a real deployment).

## Outbox flow

```
API txn: complaints + outbox{status:pending}  ──commit──▶  relay polls
relay: claim (lease) ─▶ handlers ─▶ processed      (TTL purge after 7 days)
                              └─ error ─▶ pending, nextAttemptAt = now + min(2^attempts, 300)s
                                          attempts ≥ maxAttempts ─▶ dead (kept for replay)
```

- **Atomicity.** The event row commits with the state change or not at all.
  No dual write, no lost events.
- **Lease claiming.** `find_one_and_update` selects
  `{status: pending, nextAttemptAt ≤ now}` or
  `{status: processing, lockedUntil ≤ now}`. It sets `processing`,
  `lockedBy = host-pid-uuid` and `lockedUntil = now + lease`, and increments
  `attempts`. Each claim is atomic, so N workers never share an event. A
  crashed worker's lease expires and the event is picked up again.
  Incrementing at claim time also bounds poison events that crash workers.
- **Ownership guard.** `mark_processed`, `mark_failed` and `mark_dead` filter
  on `lockedBy`. A worker whose lease was stolen cannot overwrite the new
  owner's result.
- **Idempotency.** Delivery is at-least-once and handlers must tolerate
  replays. `AuditLogHandler` upserts with `$setOnInsert`, keyed by a unique
  `eventId`. Real notification providers should use `eventId` as their
  idempotency key.
- **Ordering** is not guaranteed across workers. Consumers order by
  `occurredAt` and the complaint `version`.

## Scaling

- **Stateless API.** Scale it horizontally behind a load balancer. One Motor
  client (connection pool) per process.
- **Relay workers.** Set `OUTBOX_RELAY_ENABLED=false` on API pods and run N
  `python -m app.outbox.worker` processes. Tune throughput with
  `OUTBOX_BATCH_SIZE`, `OUTBOX_POLL_INTERVAL_SECONDS` and
  `OUTBOX_LEASE_SECONDS`.
- **Indexes** are created idempotently on startup:
  - `complaints`: unique `ticketId`; `(status|category|urgency, createdAt desc)`; `createdAt desc`.
  - `outbox`: `(status, nextAttemptAt)`; `lockedUntil`; unique `eventId`; TTL on `processedAt`.
  - `audit_log`: unique `eventId`; `(aggregateId, occurredAt)`.
  - `complaints` (auth): `(ownerId, createdAt desc)` for "my complaints".
  - `users`: unique `googleSub`; unique `email`.
- **Hot spots avoided.** The ticket counter is one atomic op outside
  transactions. Stats use a single `$facet` aggregation. Transactions stay
  short: no network calls run inside them.
- **Triage** runs in a worker thread with a hard timeout, so a slow model
  never blocks the event loop.

## Degraded mode (no transactions)

At startup the API runs `hello` to detect transaction support (replica set or
mongos). On a standalone mongod or mongomock, or with
`MONGO_USE_TRANSACTIONS=false`, the unit of work passes `session=None`, writes
run sequentially, and it logs **one** warning. The outbox and relay still work.
The only loss is atomicity between the state change and its event: a crash
between the two writes can drop an event. Use Atlas or any replica set in
production; a single-node replica set (`--replSet rs0`) works locally.

If MongoDB is down at boot, the app still starts. `/health` stays 200,
`/api/v1/health/ready` returns 503, and initialization (indexes, capability
detection) is retried on the next readiness probe.

## Future extensions

- **Async triage.** Create with `status: New` and fallback triage, emit
  `complaint.created`, and have a `TriageHandler` call Mistral and update the
  category. This removes the 1–2 s model latency from the request path.
- **Notifications.** Replace the `NotificationHandler` body with SMS,
  WhatsApp or email adapters (Twilio, Gupshup, SES). Retry and dead-lettering
  come free from the relay.
- **Broker publisher swap.** Add a `KafkaPublisher` or `RabbitPublisher`
  handler that forwards each event (key = `aggregateId` for per-complaint
  ordering). The outbox remains the source of truth, so the transactional
  guarantee does not change. MongoDB change streams can later replace polling.
- **Ops.** Add an admin endpoint to replay `dead` events, plus metrics for
  outbox lag (oldest pending `nextAttemptAt`).
