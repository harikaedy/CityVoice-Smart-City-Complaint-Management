# CityVoice Backend Architecture

FastAPI + MongoDB (Motor) + a configurable chain of AI providers (Groq, Gemini,
Mistral, or any OpenAI-compatible API). Layered, stateless API; every state change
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
          └─▶ services/triage_service.py ─▶ AI provider chain from ai_providers.json
                                            (Groq → Gemini → Mistral; never raises)
        domain/*          enums, taxonomy (category→department), status rules
        schemas/*         pydantic v2 at every boundary (camelCase on wire + in Mongo)
        core/*            settings, Mongo lifecycle + indexes, errors, logging, clock,
                          security (session JWT + cookie)

outbox/relay.py ─▶ outbox/handlers.py (AuditLogHandler, NotificationHandler, RetriageHandler)
   runs in the API process or as `python -m app.outbox.worker`
```

Errors: `AppError` subclasses map to `{detail, code}`. Examples are `NOT_FOUND`
(404), `NOT_AUTHENTICATED` / `INVALID_GOOGLE_TOKEN` (401), `FORBIDDEN` (403),
`AUTH_NOT_CONFIGURED` (503), `INVALID_STATUS_TRANSITION` / `VERSION_CONFLICT` /
`IDEMPOTENCY_KEY_REUSED` (409), `INVALID_IDEMPOTENCY_KEY` (422),
`DATABASE_UNAVAILABLE` (503) and `INTERNAL_ERROR` (500). Body validation errors
(422) keep FastAPI's default body.

## Request flows

**Create** (`POST /api/v1/complaints`):
1. `ComplaintCreate` validates the body; an optional `Idempotency-Key` header
   is validated and, if it was seen before, answered from the original
   (see [Idempotent submission](#idempotent-submission)).
2. `triage()` runs **outside** the transaction. It tries the configured AI
   providers in priority order within an 8 s budget, and records which one
   answered in `triage.provider` (see [AI triage providers](#ai-triage-providers)).
   If every provider fails, it falls back to General/Low with `source: "fallback"`.
3. `counters.next_sequence()` runs an atomic `$inc` **outside** the
   transaction, so this hot document never causes write conflicts. The
   resulting ticket is `CV-{n:04d}`, starting at CV-1016 (above the seed
   range). Gaps are acceptable.
4. `uow.run()` writes, in **one transaction**: the idempotency record (when a
   key was sent), the complaint, the `complaint.created` event and, for a
   fallback triage, a `complaint.triage_requested` event.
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

## AI triage providers

Providers are **data, not code**. Every provider speaks the OpenAI-compatible
`POST {baseUrl}/chat/completions` API, so one client serves them all.

| File | Holds | Committed? |
|------|-------|:---:|
| `backend/ai_providers.json` | the list, top to bottom = priority: `name`, `enabled`, `baseUrl`, `model`, `apiKeyEnv` (+ optional `timeoutSeconds`, `maxTokens`, `extraBody`) | yes, no secrets |
| `backend/.env` | the keys, under the names given by `apiKeyEnv` (a real environment variable wins over `.env`) | no (gitignored) |

Default order: **Groq** (`openai/gpt-oss-20b`, ~1 s) → **Gemini**
(`gemini-flash-lite-latest`, ~1–1.5 s) → **Mistral** (`mistral-small-latest`).
All three have free tiers with no card.

**Changing providers needs no restart.** Before each triage the backend checks
the modification time of both files; on a change it reloads them and clears all
cooldowns. Examples:
- Add a provider: append an entry (e.g. `"name": "openrouter"`, its `baseUrl`,
  `model`, `"apiKeyEnv": "OPENROUTER_API_KEY"`) and put the key in `.env`.
- Remove or pause one: delete the entry, or set `"enabled": false`.
- Re-prioritise: reorder the entries.
- Rotate a key: edit `.env`.

Safety rules:
- An entry without a key in the environment is skipped and logged, not treated as a failure.
- An invalid file (bad JSON, duplicate names, a non-http `baseUrl`) is rejected
  as a whole. The **last good configuration keeps running** and an error is
  logged. If the file is missing, built-in defaults with the same three
  providers are used.
- Keys never appear in logs or `repr()`.

**Per request** (`triage()`): providers are tried in order inside
`TRIAGE_TIMEOUT_SECONDS` (8 s), each capped at its `timeoutSeconds` (default
`TRIAGE_PROVIDER_TIMEOUT_SECONDS`, 5 s). The first valid JSON answer wins.
- `401/402/403/404` (bad key, no billing, no access, unknown model) put that
  provider on **cooldown** for `TRIAGE_PROVIDER_COOLDOWN_SECONDS` (600 s), so
  later requests skip it instantly.
- Timeouts, `429`, `5xx` and malformed output just move on to the next provider.
- If every provider fails, the result is the General/Low fallback, which
  triggers [deferred re-triage](#deferred-re-triage). The same chain is used
  for every re-triage attempt.

## Deferred re-triage

Spec: `docs/fault-tolerance.md` F1. A Mistral outage must not lose the AI
classification for good.

Every complaint carries `triage = {source: "ai"|"fallback", pending, attempts,
updatedAt}` (returned in the Complaint as `triage`). Documents written before
this existed, and seed data, read as `{source: "ai", pending: false,
attempts: 0, updatedAt: createdAt}`.

```
create: triage() ─ fallback ─▶ complaint{triage:{fallback, pending:true, attempts:0}}
                               + outbox complaint.triage_requested {ticketId}
                                 (maxAttempts = RETRIAGE_MAX_ATTEMPTS, same txn)
relay ─▶ RetriageHandler
   complaint missing or not pending ─▶ return (idempotent)
   triage(description)
     ai        ─▶ set category/department/urgency/aiSummary,
                  triage {ai, pending:false, attempts+1, updatedAt}  ─▶ processed
     fallback  ─▶ triage.attempts+1, raise TriageStillUnavailableError
                  ─▶ relay backoff 2, 4, 8 … 300 s, then redeliver
     fallback on the final attempt ─▶ pending:false, keep fallback, warn ─▶ processed
```

- All handler writes are compare-and-set on `triage.pending: true`
  (`ComplaintRepository.apply_ai_triage` / `record_triage_attempt`), so a
  redelivery or a second worker can't apply twice. They never touch `status`,
  `statusHistory`, `version` or `updatedAt`, so an officer's concurrent status
  change is never in conflict with a re-triage.
- The payload is only `{ticketId}`; the handler reads the description from the
  complaint. Logs carry ticket IDs only, never complaint text or emails.
- `RETRIAGE_MAX_ATTEMPTS=20` with the relay backoff covers roughly an hour of
  outage. After that the fallback stays and `pending` is cleared, so the UI
  never shows "AI triage pending" forever. (If the final delivery's worker
  crashes, the relay dead-letters the event without calling the handler, and
  the complaint stays pending until the event is replayed.)
- `complaint.triage_requested` is audited like every event, but it does not
  trigger the notification handler.

## Idempotent submission

Spec: `docs/fault-tolerance.md` F8. A citizen retrying `POST /complaints`
after a network timeout must not create a second complaint.

- Header `Idempotency-Key`: optional, 8–128 chars of `[A-Za-z0-9_-]` (a UUID
  fits). Anything else returns 422 `INVALID_IDEMPOTENCY_KEY` (an `AppError`, so
  it carries a `code`). Without the header, behaviour is unchanged (201).
- Collection `idempotency_keys`: `{ownerId, key, requestHash, ticketId,
  createdAt}`. There is a unique index on `(ownerId, key)` (keys are per user,
  so two users can use the same key independently) and a TTL on `createdAt` of
  `IDEMPOTENCY_TTL_HOURS` (default 24). If the TTL setting changes, startup
  updates the index with `collMod`.
- `requestHash` is the sha256 of the canonical JSON (sorted camelCase keys,
  no whitespace) of the **validated** body, so a formatting-only difference
  such as surrounding whitespace counts as the same request.

```
lookup (ownerId, key)                       ← before triage: no model call, no ticket number
  found, same hash  ─▶ original complaint, 200 + `Idempotent-Replayed: true`
  found, other hash ─▶ 409 IDEMPOTENCY_KEY_REUSED
  not found ─▶ triage, ticket number, uow.run:
                 insert idempotency record FIRST ─▶ complaint ─▶ outbox event(s)
               DuplicateKey on the record (concurrent retry won)
                 ─▶ re-read: same hash ─▶ replay (200) · other hash ─▶ 409
```

- With transactions, the record and the complaint commit together. Without
  them (degraded mode), the record still comes first, so a racing duplicate
  fails on the unique index **before** any complaint is written. If the
  complaint insert then fails, the record is deleted again so the retry can
  succeed. In the rare case that a record exists with no complaint yet (the
  first request is still in flight), the replay answers 503
  `SERVICE_UNAVAILABLE` ("retry shortly").
- A replay returns the complaint's **current** state, which may have been
  re-triaged since. The losing request of a race may burn a ticket number;
  gaps are fine.
- CORS exposes `Idempotent-Replayed` for cross-origin clients.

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
  - `idempotency_keys`: unique `(ownerId, key)`; TTL on `createdAt` (`IDEMPOTENCY_TTL_HOURS`).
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

- **Fully async triage.** Deferred re-triage already exists for fallbacks.
  Skipping the request-path call entirely (always fallback, then re-triage)
  would remove the 1–2 s model latency from submission.
- **Notifications.** Replace the `NotificationHandler` body with SMS,
  WhatsApp or email adapters (Twilio, Gupshup, SES). Retry and dead-lettering
  come free from the relay.
- **Broker publisher swap.** Add a `KafkaPublisher` or `RabbitPublisher`
  handler that forwards each event (key = `aggregateId` for per-complaint
  ordering). The outbox remains the source of truth, so the transactional
  guarantee does not change. MongoDB change streams can later replace polling.
- **Ops.** Add an admin endpoint to replay `dead` events, plus metrics for
  outbox lag (oldest pending `nextAttemptAt`).
