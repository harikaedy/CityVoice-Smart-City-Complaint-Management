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

outbox/relay.py ─▶ outbox/handlers.py (AuditLogHandler, NotificationHandler, RetriageHandler, EmailHandler)
   runs in the API process or as `python -m app.outbox.worker`
```

Errors: `AppError` subclasses map to `{detail, code}`. Examples are `NOT_FOUND`
(404), `NOT_AUTHENTICATED` / `INVALID_GOOGLE_TOKEN` (401), `FORBIDDEN` (403),
`AUTH_NOT_CONFIGURED` (503), `INVALID_STATUS_TRANSITION` / `VERSION_CONFLICT` /
`IDEMPOTENCY_KEY_REUSED` (409), `INVALID_IDEMPOTENCY_KEY` / `INVALID_MAPS_LINK`
(422), `RATE_LIMITED` (429, with a `Retry-After` header),
`GEOCODING_UNAVAILABLE` / `DATABASE_UNAVAILABLE` (503) and `INTERNAL_ERROR`
(500). An `AppError` may carry response headers. Body validation errors (422)
keep FastAPI's default body.

## Request flows

**Create** (`POST /api/v1/complaints`):
1. `ComplaintCreate` validates the body; an optional `Idempotency-Key` header
   is validated and, if it was seen before, answered from the original
   (see [Idempotent submission](#idempotent-submission)). Optional fields:
   `previewId`, `coordinates {lat, lng}` (range-checked) and `locationSource`
   (`gps` | `map` | `maps_link` | `text`).
2. `triage()` runs **outside** the transaction. It tries the configured AI
   providers in priority order within an 8 s budget, and records which one
   answered in `triage.provider` (see [AI triage providers](#ai-triage-providers)).
   If every provider fails, it falls back to General/Low with `source: "fallback"`.
   With a reusable `previewId` the stored preview is used instead (see
   [AI preview](#ai-preview)). The AI latency is stored as `triage.latencyMs`.
   In parallel, when `coordinates` are given, the internal `areaName` is
   resolved from the geocode cache or a best-effort reverse geocode
   (`COMPLAINT_GEOCODE_TIMEOUT_SECONDS`, 2 s); on any failure it is null and
   the complaint is filed anyway.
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
- `complaint.triage_requested` is audited like every event. The notification
  handler runs after the re-triage handler and tells the owner once the AI
  result has landed (see [Notifications](#notifications)).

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
| `GET /me/complaints?status&limit&offset` | Page of the caller's complaints, newest first. `status` is a status or `Open` (New + In Progress) |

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
| `POST`/`DELETE /complaints/{id}/share` | 401 | own; others 404 | own; others 404 |
| `GET /notifications…`, `POST /notifications/…` | 401 | own | own |
| `POST /triage/preview`, `/geo/*` | rate limited | rate limited | rate limited |
| `GET /share/{token}`, `GET /stats/public` | public | public | public |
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

## Device cookie & rate limits

Spec: UI revamp §10. The AI preview and the geo helpers work **without
sign-in**, and behind the Vite proxy / dev tunnel every request has the same
IP, so limits are counted **per device**, not per IP.

- **`cv_did`** (`core/device.py` middleware): a random 128-bit URL-safe id,
  set when missing or malformed. `HttpOnly; SameSite=Lax; Path=/;
  Max-Age=1 year; Secure=COOKIE_SECURE`. The same request already counts
  against the new id (`request.state.device_id`). It identifies a browser for
  rate limiting only.
- **`RateLimiter`** (`services/rate_limiter.py`): fixed windows, with counters in
  Mongo `rate_limits` (`{_id: "bucket:scope:id:windowSeconds:index", count,
  expiresAt}`), one atomic `$inc` upsert each, and a TTL on `expiresAt`. So
  limits hold across API processes. Each request is counted per **device**,
  per **user** when signed in, then against a **global** ceiling.
- A refused request is **not counted**: its increments are rolled back. A
  device hammering past its per-minute limit doesn't burn its daily
  allowance, and a blocked device can't drain the global quota.
- Over a limit: `429 RATE_LIMITED` with `Retry-After` (seconds to the end of
  the window). CORS exposes `Retry-After`.

| Bucket | Endpoints | Per device / user | Global |
|---|---|---|---|
| `preview` | `POST /triage/preview` (AI calls only, see below) | 10/min, 100/day | 600/day |
| `geo` | `GET /geo/reverse`, `POST /geo/parse-maps-link` | 30/min, 300/day | 5000/day |

All of these are settings (`RATE_LIMIT_*`, `RATE_LIMIT_ENABLED`); see `.env.example`.

## AI preview

`POST /triage/preview {description}` (20–2000 chars, no sign-in) →
`{previewId, category, department, urgency, summary, provider, source}`.

```
hash = sha256(stripped description)
unexpired AI preview with this hash? ─▶ return it  (no AI call, not rate limited)
else rate limit (preview bucket) ─▶ triage() ─▶ store triage_previews
     {previewId (128-bit), descriptionHash, triage{…, latencyMs}, createdAt}
```

- Previews live `TRIAGE_PREVIEW_TTL_MINUTES` (15). The TTL monitor is lazy, so
  every read also filters on `createdAt`.
- Only `source: "ai"` previews are ever reused; a fallback preview is shown
  but the next request tries the AI again.
- **`POST /complaints` + `previewId`** reuses the stored triage only when the
  preview exists, is unexpired, is an AI result and its `descriptionHash`
  matches the submitted (stripped) description. Otherwise it triages as
  normal. The client never sends triage results, so they can't be forged.
  The complaint keeps the preview's `latencyMs`.

## Geocoding & Google Maps links

- **`GET /geo/reverse?lat&lng`** → `{lat, lng, areaName, displayName}`. It
  uses `NominatimClient` (`services/geo_service.py`):
  `GET …/reverse?format=jsonv2&zoom=16&addressdetails=1&accept-language=en`
  through httpx with `User-Agent: CityVoice/1.0` (no personal or contact
  data).
  - **One instance per process** spaces calls at least
    `NOMINATIM_MIN_INTERVAL_SECONDS` (1 s) apart. Slots are reserved
    synchronously, so concurrent requests queue.
  - Answers are cached in `geocode_cache`, keyed by coordinates rounded to 4
    decimals, for 30 days. Failures are not cached.
  - `areaName` = "Locality, City" from `suburb | neighbourhood |
    city_district` + `city | town | village`. With no address, both names
    fall back to `"lat, lng"`.
  - A Nominatim outage gives 503 `GEOCODING_UNAVAILABLE`.
- **`POST /geo/parse-maps-link {url}`** → `{lat, lng, areaName, displayName,
  outsideTamilNadu}` (`services/maps_link.py`).
  - **Formats:** `!3d…!4d…` (place data, tried first), then the
    `q`/`query`/`ll`/`daddr`/`destination` params (`"lat,lng"`, optional
    `loc:`), then `@lat,lng`. A missing scheme is accepted.
    `consent.google.com?continue=` is unwrapped.
  - **Short links** (`maps.app.goo.gl/…`, `goo.gl/maps/…`): redirects are
    followed **manually**, at most 5 hops within 3 s in total, without
    reading bodies. Every URL in the chain must be http(s) on a Google host
    (`goo.gl`, `maps.app.goo.gl`, `google.<tld>` and its subdomains), on the
    default port and without credentials. Anything else is refused before
    it is fetched.
  - A pasted full Google URL is **never fetched**; only short-link chains
    are.
  - No coordinates found → 422 `INVALID_MAPS_LINK`.
  - `outsideTamilNadu` is a bounding-box check (8.0–13.6 N, 76.2–80.4 E): a
    soft warning, not an error.
  - If the geocoder is down, the coordinates are still returned, named
    `"lat, lng"`.
- **Complaints** store `coordinates`, `locationSource` (both returned; null
  for old documents) and the internal `areaName` (not in `ComplaintRead`;
  shown only on the share view).

## Notifications

In-app notifications for the bell. The outbox `NotificationHandler` creates
them (it replaced the old logging stub) in `notifications`:
`{userId, type, ticketId, titleKey, params, readAt, createdAt, eventId}`.

| Event | Recipient | `type` / `titleKey` / `params` |
|---|---|---|
| `complaint.status_changed` | owner | `status_changed` / `notif.statusChanged` / `{ticketId, status}` |
| `complaint.triage_requested`, after a **successful** re-triage | owner | `retriaged` / `notif.retriaged` / `{ticketId, category}` |
| `complaint.created` with urgency **Critical** | every admin | `new_critical` / `notif.newCritical` / `{ticketId, category}` |

- **Re-triage:** the handler is registered after `RetriageHandler` on
  `complaint.triage_requested`. It reads the complaint and notifies only when
  `triage.pending` is false and the source is `ai`. A re-triage that is still
  failing raises, so no notification is created; giving up keeps the
  fallback, so none is created then either.
- **Idempotent:** an upsert on the unique `(eventId, userId)` index means
  redeliveries never notify twice. Seed complaints have no owner and notify
  nobody.
- **TTL:** 90 days (`NOTIFICATION_TTL_DAYS`). `titleKey` + `params` are
  translated by the frontend.
- **Endpoints** (signed in, always scoped to the caller):

  | Endpoint | Result |
  |---|---|
  | `GET /notifications?limit` (1–50, default 20) | `{items: [{id, type, ticketId, titleKey, params, readAt, createdAt}]}`, unread first, then newest |
  | `GET /notifications/unread-count` | `{count}` |
  | `POST /notifications/{id}/read` | 204. Someone else's id, or an unknown one, gives 404 |
  | `POST /notifications/read-all` | 204 |

## Share links

- **`POST /complaints/{ticketId}/share`** → `{token, createdAt}`. **Owner
  only:** everyone else, admins included, gets the same 404 as a missing
  ticket. It returns the active link if there is one (an atomic upsert on
  `{ticketId, revoked: false}`), otherwise a new 128-bit URL-safe token.
- **`DELETE /complaints/{ticketId}/share`** → 204. Marks the link
  `revoked: true` (kept, so the token stays dead). The next POST issues a
  new token.
- **`GET /share/{token}`** (public) returns **exactly** `{ticketId, category,
  department, urgency, status, statusHistory, areaName, createdAt}`. It is
  built field by field, never from the full document. An unknown or revoked
  token gives 404. It never includes the description, the AI summary, the
  owner, the photo, the free-text location or the coordinates.

## Public stats, search & sort

- **`GET /stats/public`** (public) → `{total, resolvedPercent,
  avgTriageSeconds}`.
  - One `$facet` aggregation; `avgTriageSeconds` averages `triage.latencyMs`
    over AI-triaged complaints (null if none).
  - It is cached in process memory for 60 s (`PUBLIC_STATS_CACHE_SECONDS`).
  - It returns no complaint content.
- **Admin `GET /complaints`** gains:
  - `q` (≤ 100 chars) matches:
    - the ticket ID by prefix, case-insensitive (an anchored regex on the
      upper-cased ID, so it uses `uniq_ticketId`; bare digits mean
      `CV-<digits>`), **or**
    - case-insensitive literal text in `aiSummary` or `location`.

    The input is always `re.escape`d. There is no text index, because Tamil
    tokenisation is poor.
  - `sort`: `newest` (default) or `oldest`. `urgency` gives Critical > High >
    Low, then newest; it uses an aggregation with a computed `$cond` rank.
- **`GET /me/complaints?status=`** takes `New`, `In Progress`, `Resolved` or
  `Open` (= New + In Progress).

**Seed:** the 15 seed complaints carry their real Chennai coordinates, an
`areaName`, `locationSource: "map"` and a plausible `triage.latencyMs`, so
maps and the public stats work in the demo.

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

## Complaint photos

- **`POST /api/v1/media/complaint-photo`** (multipart, field `file`) → 201
  `{publicId, url, width, height}`. **Signed in only** (401), and rate limited
  per user (`RATE_LIMIT_UPLOAD_PER_DAY`, 429). The size is checked while the
  body streams in: a `Content-Length` over `UPLOAD_MAX_BYTES` plus 64 KB of
  framing is refused before any byte is read, and a chunked body is cut off
  at the same limit (413 `PHOTO_TOO_LARGE`).
- **Validation order.** Magic bytes decide the type (JPEG `FF D8 FF`, PNG,
  WebP). The file name and client MIME are ignored, and anything else is 415
  `PHOTO_UNSUPPORTED_TYPE`. Pillow then opens and fully decodes the image (422
  `PHOTO_INVALID`). A pixel-count cap guards against decompression bombs.
- **Re-encode.** The image is rotated upright from its EXIF orientation,
  flattened onto white if it has transparency, capped at 2048 px on the long
  side and saved as JPEG quality 85. Saving writes pixels only, so EXIF and
  GPS are dropped. The original bytes are never stored.
- **Storage.** The `cloudinary` SDK uploads in `asyncio.to_thread` to
  `<CLOUDINARY_FOLDER>/<ownerId>/`, signed with the API secret on the server.
  The `ImageStore` protocol is the seam the tests stub. Missing credentials
  answer 503 `MEDIA_NOT_CONFIGURED`; a storage error answers 502
  `PHOTO_UPLOAD_FAILED`.
- **`media_uploads`** `{_id: publicId, ownerId, url, width, height, bytes,
  createdAt, usedBy, expireAt}`. An unused upload has `expireAt` (7 days);
  the TTL index removes the row then. Attaching `$unset`s `expireAt`, so a used
  photo never expires. The Cloudinary asset itself is not deleted by the TTL.
- **Attach once.** `POST /complaints` takes `photoPublicId`. The pre-check
  (owner matches, unused) runs before triage. Inside the create transaction
  the claim is a compare-and-set on `{_id, ownerId, usedBy: null}`. Zero
  matches give 422 `PHOTO_NOT_FOUND` and nothing is written.
- **Shape.** `complaint.photo` is `{url, publicId, width, height}` or null
  (old documents). It appears on the owner and admin views. The public share
  view is built field by field and never includes it.

## Status-change email

- **Trigger.** Every `complaint.status_changed` event goes to `EmailHandler`
  (outbox, at-least-once). The payload carries the fields the email needs
  (owner email and name, category, AI summary, a 280-character description
  excerpt, location, the photo URL and the actor's email). Events queued
  before this change lack them, so the handler tolerates nulls.
- **Recipients.** The citizen (`ownerEmail`, when present) gets the citizen
  template. Every `ADMIN_EMAILS` address gets the team template, including the
  admin who made the change. Addresses are lower-cased and de-duplicated, so a
  citizen who is also an admin gets only the citizen message.
- **Idempotency.** Each recipient has an `email_deliveries` row with `_id =
  "<eventId>:<recipient>"`, written after the send. A redelivered event skips
  recipients already recorded. A send failure raises, so the relay retries
  with backoff, and only the recipients still missing get the retry. A crash
  between the send and the record can repeat one send. Resend's
  `Idempotency-Key` header is set to the same key to close that window.
- **Senders.** `EMAIL_PROVIDER=log` (default) logs the subject and a masked
  recipient (`p***@gmail.com`) and never the body. `EMAIL_PROVIDER=resend`
  posts to `https://api.resend.com/emails` with a Bearer key. The API refuses
  to start without `RESEND_API_KEY`.
- **Content.** `services/email/templates.py` holds pure functions that return
  `(subject, html, text)`. Subjects follow the transition table (citizen) and
  `[Urgency] ticket From → To · Category` (team). Subjects are single-line
  and cut at 150 characters. Every dynamic value in the HTML is escaped, and
  links are built only from `APP_PUBLIC_URL` (http or https). Photos use the
  Cloudinary transform `w_480,c_limit`.
- **Logs** carry ticket ids and counts only: no addresses in full, no
  descriptions, no tokens.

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
  - `rate_limits`: keyed by `_id`; TTL on `expiresAt` (end of the window).
  - `triage_previews`: unique `previewId`; `(descriptionHash, createdAt desc)`; TTL on `createdAt` (`TRIAGE_PREVIEW_TTL_MINUTES`).
  - `geocode_cache`: keyed by `_id` (rounded `"lat,lng"`); TTL on `createdAt` (`GEOCODE_CACHE_TTL_DAYS`).
  - `notifications`: unique `(eventId, userId)`; `(userId, readAt, createdAt desc)`; TTL on `createdAt` (`NOTIFICATION_TTL_DAYS`).
  - `share_links`: unique `token`; `(ticketId, revoked)`.
  - Settings-driven TTLs are updated in place with `collMod` when the setting changes.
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
- **More notification channels.** Add SMS, WhatsApp or email adapters
  (Twilio, Gupshup, SES) as further handlers next to the in-app
  `NotificationHandler`, using `eventId` as the provider idempotency key.
  Retry and dead-lettering come free from the relay.
- **Broker publisher swap.** Add a `KafkaPublisher` or `RabbitPublisher`
  handler that forwards each event (key = `aggregateId` for per-complaint
  ordering). The outbox remains the source of truth, so the transactional
  guarantee does not change. MongoDB change streams can later replace polling.
- **Ops.** Add an admin endpoint to replay `dead` events, plus metrics for
  outbox lag (oldest pending `nextAttemptAt`).
