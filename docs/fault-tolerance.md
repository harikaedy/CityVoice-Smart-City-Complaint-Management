# CityVoice — Fault-Tolerance Design & TODO

Companion to [`design.md`](./design.md) and [`backend-architecture.md`](./backend-architecture.md).

**Goal:** no single failure (AI provider, database node, worker, API instance, network, or a bug in one widget) loses a citizen's complaint, corrupts its state, or takes the whole product down. When a dependency fails, CityVoice **degrades gracefully** and **recovers on its own**.

**Legend:** ✅ done · ⬜ todo · Priority **P0** = before demo (cheap, high value) · **P1** = production readiness · **P2** = scale / hardening · Effort **S** <1h · **M** 1–4h · **L** 1 day+

---

## 1. Failure-mode map (what can break → what happens today → target)

| # | Failure | Detected by | Impact today | Target behaviour |
|---|---------|-------------|--------------|------------------|
| F1 | Mistral down, slow, 402/429 | timeout / exception | Complaint saved as *General / Low*, **never re-triaged** | Saved, marked `triage=pending`, re-triaged automatically when Mistral recovers |
| F2 | MongoDB primary fails | driver | Atlas elects a new primary in ~5–15 s; in-flight writes retried by the driver | Same, plus client-side retry for idempotent requests |
| F3 | Whole DB unreachable | `/health/ready` → 503 | API up but every data call errors | LB stops routing; clear "service busy" UI; alert fires |
| F4 | Crash between "save complaint" and "publish event" | — | ✅ Impossible: one transaction | — |
| F5 | Outbox handler throws | relay | ✅ Retry with backoff → dead after N | Plus alert + admin replay |
| F6 | Relay worker dies mid-event | lease expiry | ✅ Another worker re-claims after 30 s | Plus lag metric/alert |
| F7 | Same event delivered twice | unique `eventId` | ✅ Idempotent audit write | Keep every new handler idempotent |
| F8 | Citizen retries POST after a network timeout | — | ⚠️ **Duplicate complaint** | Idempotency key → same complaint returned |
| F9 | Two officers change the same complaint | compare-and-set | ✅ Loser gets 409 | Plus expose `version` so the UI can show "changed by someone else" |
| F10 | Only one API instance and it crashes | — | ⚠️ **Full outage** | ≥2 stateless instances behind a load balancer |
| F11 | `SESSION_SECRET` missing on one instance | startup warning | ⚠️ Sessions differ per instance → random logouts | Fail fast at startup in production |
| F12 | Google sign-in or cert endpoint down | exception | New logins fail; ✅ existing sessions keep working | Cached Google certs; clear UI message |
| F13 | Traffic spike / abuse on POST or auth | — | ⚠️ Unbounded load on Mistral + DB | Rate limits + request size limits |
| F14 | One React component throws | — | ⚠️ Whole page goes blank | Error boundaries per section |
| F15 | Session expires mid-form | 401 | ✅ Message shown, ⚠️ **typed text lost on re-login** | Draft auto-saved and restored |
| F16 | Frontend chunk fails to load after a redeploy | Suspense | ⚠️ Admin page stuck/blank | Retry import, then prompt reload |
| F17 | Leaked secrets (Mongo password, Mistral key shared in chat) | — | ⚠️ Compromise risk | Rotate, secrets manager |

---

## 2. TODO by layer

### 2.1 AI triage (Mistral) — F1

- [x] ✅ Timeout (`TRIAGE_TIMEOUT_SECONDS=8`) so a hung call can't block a request forever
- [x] ✅ Safe fallback (*General / Low*), so submission never fails because of AI
- [x] ✅ Output validated against a fixed taxonomy; unknown categories coerced
- [x] ✅ **P0 · S** Record triage provenance on every complaint: `triage: { source: "ai" | "fallback", pending, attempts, updatedAt }`. Old and seeded complaints read as `ai`.
- [x] ✅ **P0 · M** **Deferred re-triage via the outbox.** On fallback, a `complaint.triage_requested` event is written in the same transaction. `RetriageHandler` retries Mistral with the relay's backoff (`RETRIAGE_MAX_ATTEMPTS`, default 20 ≈ 1 h) and updates category/department/urgency through a compare-and-set that never touches status. On the final attempt it settles as `fallback`. The UI shows an "AI triage pending" badge, and Track re-checks every 15 s.
  - ⚠️ Known gap: a worker crash *during* the final delivery dead-letters the event, so the complaint stays pending. This is covered by the dead-letter replay TODO in §2.3.
- [x] ✅ **P1 · S** **Per-provider breaker for permanent errors.** `401/402/403/404` put that provider on a cooldown (`TRIAGE_PROVIDER_COOLDOWN_SECONDS`, 600 s), so requests skip it instantly; any config change clears it.
  - ⬜ Still open: a consecutive-failure breaker for *transient* outages (repeated 5xx/timeouts).
- [x] ✅ **P1 · S** Classify errors: `429`/`5xx`/timeouts/malformed output move on to the next provider within the time budget; `401/402/403/404` are treated as configuration problems (cooldown + warning log).
- [ ] ⬜ **P1 · M** Second-level fallback: a lightweight **keyword/rule classifier** (e.g. "sewage", "கழிவுநீர்" → Drainage & Sewage) used when the breaker is open, which beats *General / Low* for most complaints.
- [ ] ⬜ **P2 · S** Shorter budget on the request path (e.g. 4 s) now that re-triage exists; the async path can afford longer waits.
- [x] ✅ **P2 · M** **Provider fallback chain**, configured as data (`backend/ai_providers.json` + keys in `.env`, hot-reloaded): Groq → Gemini → Mistral by default, and any OpenAI-compatible API can be added without code. Each complaint records `triage.provider`.

### 2.2 Database (MongoDB Atlas) — F2, F3, F4

- [x] ✅ Replica set (Atlas): automatic primary failover
- [x] ✅ Multi-document transactions with `majority` read/write concern
- [x] ✅ `with_transaction` retries `TransientTransactionError` / `UnknownTransactionCommitResult`
- [x] ✅ Retryable writes and reads (PyMongo defaults)
- [x] ✅ Readiness endpoint returns 503 while the DB is unreachable; index setup retried
- [x] ✅ Degraded (non-atomic) mode with a one-time warning when transactions are unavailable
- [ ] ⬜ **P1 · S** Explicit client timeouts and pool settings: `serverSelectionTimeoutMS`, `connectTimeoutMS`, `socketTimeoutMS`, `maxPoolSize`, `waitQueueTimeoutMS`, so a DB stall fails fast instead of piling up requests.
- [ ] ⬜ **P1 · S** In production, **refuse to start** without transaction support (`REQUIRE_TRANSACTIONS=true`), so degraded mode is only allowed in dev.
- [ ] ⬜ **P1 · S** Enable Atlas **continuous backup / point-in-time restore**; document the restore drill.
- [ ] ⬜ **P2 · S** Route `/stats` aggregations to secondaries (`secondaryPreferred`) so analytics load can't starve writes.
- [ ] ⬜ **P2 · M** MongoDB `$jsonSchema` validators on `complaints` and `outbox`: a last line of defence against malformed writes from a buggy code path.
- [ ] ⬜ **P2 · L** Multi-region Atlas cluster for regional-outage tolerance.

### 2.3 Outbox & background processing — F5, F6, F7

- [x] ✅ Transactional outbox: state change + event commit atomically
- [x] ✅ Lease-based claiming (`lockedUntil`, `lockedBy`); expired leases re-claimed
- [x] ✅ Lease-holder guard, so a zombie worker can't overwrite the new owner's result
- [x] ✅ Exponential backoff `min(2ⁿ, 300)` s; dead-letter after `maxAttempts`
- [x] ✅ Idempotent handlers (unique `eventId` on `audit_log`)
- [x] ✅ Standalone worker (`python -m app.outbox.worker`) for horizontal scaling; graceful shutdown
- [x] ✅ TTL clean-up of processed events
- [ ] ⬜ **P1 · M** **Admin dead-letter view + replay endpoint** (`GET /admin/outbox?status=dead`, `POST /admin/outbox/{eventId}/replay`), so failed events are visible and recoverable without DB access.
- [ ] ⬜ **P1 · S** Outbox health in `/health/ready`: pending count, age of the oldest pending event (**lag**), dead count.
- [ ] ⬜ **P1 · M** **Per-handler delivery state** (`deliveries: {audit: done, notify: failed}`), so a failing notification handler doesn't re-run, and doesn't block, the audit handler.
- [ ] ⬜ **P1 · S** Run the relay as **≥2 workers** in production (`OUTBOX_RELAY_ENABLED=false` on API instances).
- [ ] ⬜ **P2 · M** Replace polling with **change streams** (keep polling as the fallback) for lower latency and load.
- [ ] ⬜ **P2 · M** Publisher abstraction so events can go to Kafka/RabbitMQ/SNS without changing services.

### 2.4 API / application tier — F8, F10, F11, F13

- [x] ✅ Stateless API (session in a signed cookie, no in-memory state)
- [x] ✅ Central exception handlers → consistent `{detail, code}`; no stack traces to clients
- [x] ✅ Liveness `/health` vs readiness `/api/v1/health/ready`
- [x] ✅ **P0 · M** **Idempotency key on `POST /complaints`**:
  - The client sends `Idempotency-Key`.
  - The server stores `(ownerId, key, requestHash)` in `idempotency_keys`, with a unique index and a TTL of `IDEMPOTENCY_TTL_HOURS`, written in the same transaction as the complaint.
  - A repeat returns the original with `200` + `Idempotent-Replayed: true`; reusing a key with a different body returns `409 IDEMPOTENCY_KEY_REUSED`; a malformed key returns `422`.
  - The lookup runs before triage, so a retry costs no AI call (F8).
- [x] ✅ **P0 · S** **Fail fast in production when `SESSION_SECRET` is missing**: `ENVIRONMENT=production` refuses to start without a shared secret of at least 32 characters, or with `AUTH_DEV_LOGIN=true`. A random per-process secret breaks multi-instance sessions (F11).
- [ ] ⬜ **P1 · M** **Rate limiting** per IP and per user: stricter on `POST /complaints`, `/auth/google`, `/auth/dev-login`; returns `429` with `Retry-After`.
- [ ] ⬜ **P1 · S** Request body size limit and per-request timeout middleware.
- [ ] ⬜ **P1 · S** **Correlation ID** middleware (`X-Request-ID`), included in every log line and copied into outbox events, so one complaint can be traced end to end.
- [ ] ⬜ **P1 · M** Run **≥2 API instances** behind a load balancer that uses the readiness probe (F10).
- [ ] ⬜ **P2 · S** Bulkhead: cap concurrent outbound Mistral calls (`asyncio.Semaphore`) so an AI slowdown can't exhaust the thread pool.

### 2.5 Authentication (Google) — F12

- [x] ✅ Sessions verified locally (HS256 JWT, pinned algorithm), so a Google outage doesn't sign out existing users
- [x] ✅ Demo fallback login behind `AUTH_DEV_LOGIN` (off by default)
- [ ] ⬜ **P1 · S** Cache Google's signing certificates (honour `Cache-Control`) instead of fetching them on every sign-in.
- [ ] ⬜ **P1 · S** Small clock-skew leeway (e.g. 30 s) on JWT `exp`/`iat` checks across instances.
- [ ] ⬜ **P2 · M** Session revocation: a `tokenVersion` on the user, bumped on logout-everywhere or role change, so revoking access doesn't have to wait for the 8 h expiry.

### 2.6 Data integrity & concurrency — F9

- [x] ✅ Compare-and-set status updates on `status` + `version`
- [x] ✅ Server-side transition rules (409 on illegal moves)
- [x] ✅ Atomic ticket counter (outside the transaction; gaps acceptable)
- [x] ✅ Unique indexes: `ticketId`, `eventId`, user `googleSub` / `email`
- [ ] ⬜ **P1 · S** Return `version` in the Complaint response and send `expectedVersion` from the admin UI, so the officer sees "updated by someone else, reloaded" instead of a silent overwrite.
- [ ] ⬜ **P2 · S** Reconciliation job: complaints whose `complaint.created` event is missing (a degraded-mode leftover) get their event re-emitted.

### 2.7 Frontend — F14, F15, F16

- [x] ✅ Friendly error banners for network / 4xx / 5xx
- [x] ✅ Stale-response guards (request sequence numbers) on dashboard, Track
- [x] ✅ Optimistic status update with revert on failure; auto-refresh paused during updates
- [x] ✅ Admin bundle lazy-loaded (a chart failure can't break citizen pages)
- [ ] ⬜ **P0 · S** **React error boundaries** around the dashboard widgets (KPIs, each chart, table) and each route, so one crash shows a "this section failed, retry" card instead of a blank page.
- [x] ✅ **P0 · S** **Draft preservation**: the Submit form auto-saves to `sessionStorage` (`cv:submit-draft`), is restored after a reload or re-sign-in, and is cleared on success.
- [x] ✅ **P0 · S** **Idempotency-Key** per submission: reused when the same content is retried (stored with the draft, so it survives a reload), and a new key when the content changes or after success (pairs with 2.4).
- [ ] ⬜ **P1 · S** Retry **idempotent GETs only** with backoff + jitter (max 3) on network errors / 502 / 503; never auto-retry POST without an idempotency key.
- [ ] ⬜ **P1 · S** Lazy-chunk failure: retry `import()` once, then show "a new version is available, reload".
- [ ] ⬜ **P1 · S** Global "service degraded" banner driven by `/health/ready` (e.g. "AI triage is delayed; complaints are still being saved").
- [ ] ⬜ **P2 · M** Offline queue (PWA): submit while offline, sync when back online.

### 2.8 Observability & alerting

- [x] ✅ Structured logging (no emails/tokens in logs)
- [x] ✅ Audit log of every state change (via outbox)
- [ ] ⬜ **P1 · M** Metrics: request rate / error rate / p95 latency per route, **triage fallback rate**, Mistral latency, **outbox lag**, **dead-letter count**, DB pool waits.
- [ ] ⬜ **P1 · S** Alerts: dead-letter > 0, outbox lag > 60 s, fallback rate > 20 % over 5 min, readiness failing, 5xx rate > 2 %.
- [ ] ⬜ **P1 · S** Error tracking (e.g. Sentry) for backend and frontend.
- [ ] ⬜ **P2 · M** Distributed tracing (OpenTelemetry) across API → Mistral → DB → relay.

### 2.9 Deployment & operations — F10, F17

- [ ] ⬜ **P0 · S** **Rotate the MongoDB password and the Mistral key** (both were shared in chat); keep them only in `.env` / a secrets manager.
- [ ] ⬜ **P1 · S** **Startup config validation**: required settings present and well-formed, or exit with a clear message.
- [ ] ⬜ **P1 · M** Dockerfiles for API, worker, and frontend (static build served by a CDN / nginx).
- [ ] ⬜ **P1 · M** Rolling, zero-downtime deploys gated on readiness; graceful drain on SIGTERM.
- [ ] ⬜ **P1 · S** Runbooks: Mistral down · outbox lag/dead letters · DB failover · secret rotation · restoring from backup.
- [ ] ⬜ **P2 · M** Autoscaling for API (CPU/latency) and workers (outbox lag).

### 2.10 Testing fault tolerance

- [ ] ⬜ **P1 · M** Unit tests: triage fallback paths, circuit-breaker states, relay backoff/dead-letter, lease expiry + zombie guard, compare-and-set conflict, idempotency-key replay.
- [ ] ⬜ **P1 · M** Integration tests against a **real replica set** (a Testcontainers mongo replica set, or an Atlas test cluster), because mongomock can't test transactions.
- [ ] ⬜ **P1 · S** **Chaos drills:**
  - Atlas **"Test Failover"** button during a load test
  - Kill a relay worker mid-dispatch
  - Inject Mistral timeouts/402s
  - Stop the DB, verify 503 readiness and recovery
- [ ] ⬜ **P2 · M** Load test (k6 / Locust): 200 concurrent submits, verify no duplicates, no lost events, p95 under budget.

---

## 3. Rollout plan

| Phase | When | Items | Outcome |
|-------|------|-------|---------|
| **A — Demo-safe** | Before judging | Triage provenance + deferred re-triage · idempotency key (API + UI) · error boundaries · draft preservation · `SESSION_SECRET` fail-fast · rotate secrets | No duplicates, no lost drafts, no blank pages; AI outages heal themselves |
| **B — Production-ready** | Post-hackathon | Circuit breaker + error classification · rule-based fallback classifier · DB timeouts · dead-letter replay · outbox health · rate limits · correlation IDs · ≥2 API + ≥2 workers · metrics/alerts · backups · runbooks · fault-tolerance tests | Survives any single-component failure, with alerting |
| **C — Scale** | Growth | Change streams · per-handler delivery · secondary reads · schema validators · tracing · autoscaling · multi-region · offline PWA | Regional resilience and elastic load |

## 4. Design principles (apply to every new feature)

1. **Never lose citizen input.** Persist first, enrich later (AI, notifications) via the outbox.
2. **Every external call has a timeout, a fallback, and a breaker.**
3. **Every write that can be retried is idempotent** (idempotency keys, unique `eventId`s).
4. **State changes and their events commit together**, or not at all.
5. **Degrade visibly, not silently.** Mark fallback data, surface degraded mode in UI and metrics.
6. **Fail fast on misconfiguration** in production, but keep dev forgiving.
7. **If it isn't monitored, it isn't fault-tolerant.** Every failure mode above has a metric or alert.
