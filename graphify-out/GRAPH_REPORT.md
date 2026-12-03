# Graph Report - Hackathon  (2026-12-03)

## Corpus Check
- Corpus is ~47,378 words - fits in a single context window. You may not need a graph.

## Summary
- 998 nodes · 2457 edges · 70 communities (46 shown, 24 thin omitted)
- Extraction: 90% EXTRACTED · 10% INFERRED · 0% AMBIGUOUS · INFERRED: 249 edges (avg confidence: 0.91)
- Token cost: 240,377 input · 0 output

## Community Hubs (Navigation)
- Admin Dashboard UI
- Citizen Track & Confirmation UI
- Domain Enums & Models
- API Routers & Schemas
- Unit of Work & DI
- Login & Auth UI
- Complaint Service Core
- Frontend Package Config
- Repository Layer Base
- App Shell & Error Boundary
- User Auth Service
- AI Triage Service
- Application Errors
- Mongo Connection & Indexes
- Complaint Repository
- Complaints API Endpoints
- App Entry & Worker Boot
- Settings & Config
- Stats Aggregation
- Outbox Relay Mechanics
- Hackathon Plan & Tier 0
- Google Login & Roles
- Session Tokens (JWT)
- Outbox Repository
- Design Doc & Agent Roster
- Idempotency Repository
- Submit Form Flow
- CityVoice Product Overview
- Layout & Icon Set
- Counters & Service Wiring
- Auth Endpoints & Cookies
- Event Handler Registry
- Audit Log Handler
- Dependencies & CAS Writes
- FastAPI Lifespan & Relay
- Fault-Tolerance Failure Map
- My Complaints API
- Outbox Events & Re-triage
- Status Transitions & Collections
- Submit Draft Autosave
- Clock & Handler Utils
- Exception Handlers
- Idempotency Record Hashing
- Tier 1-2 Roadmap Features
- Idempotency-Key Header
- Architecture & Flow Docs
- Triage Fallback & Circuit Breaker
- Vite Icon Sprite
- Seed Script
- Dev Login Validation
- Auth Dependencies
- Oxlint Config
- My Complaints Pager
- Squad Coordination Skill
- Event Factory Helpers
- Transactional Outbox Deploy
- Vite Favicon
- Frontend API Client Task
- Scaffold Task
- Admin Dashboard Task

## God Nodes (most connected - your core abstractions)
1. `ComplaintService` - 42 edges
2. `ComplaintRepository` - 38 edges
3. `Settings` - 35 edges
4. `MongoSession` - 30 edges
5. `CamelModel` - 27 edges
6. `OutboxEvent` - 27 edges
7. `CurrentUser` - 26 edges
8. `ComplaintRead` - 22 edges
9. `react` - 22 edges
10. `ComplaintStatus` - 21 edges

## Surprising Connections (you probably didn't know these)
- `Layered FastAPI Backend` --conceptually_related_to--> `CityVoice Backend Architecture`  [INFERRED]
  README.md → docs/backend-architecture.md
- `CityVoice Backend Architecture` --references--> `fastapi`  [INFERRED]
  docs/backend-architecture.md → backend/requirements.txt
- `Complaint Data Model` --shares_data_with--> `API Contract v1`  [INFERRED]
  docs/design.md → .claude/skills/squad-coordination/SKILL.md
- `outbox/unit_of_work.py (uow.run)` --implements--> `Transactional Outbox`  [INFERRED]
  docs/backend-architecture.md → README.md
- `Fault-tolerance Design Principles` --rationale_for--> `Transactional Outbox`  [INFERRED]
  docs/fault-tolerance.md → README.md

## Import Cycles
- 2-file cycle: `frontend/src/components/admin/ComplaintTable.jsx -> frontend/src/components/admin/StatusSelect.jsx -> frontend/src/components/admin/ComplaintTable.jsx`

## Hyperedges (group relationships)
- **Test-Driven Backend Tasks** — plan_task1_scaffold, plan_task2_triage, plan_task3_complaints_api, plan_task4_stats_seed [EXTRACTED 1.00]
- **POST /complaints create flow** — frontend_src_pages_submit, complaint_flow_create_complaint, complaint_flow_complaint_service_create, backend_architecture_triage_service, backend_architecture_next_sequence, backend_architecture_unit_of_work, backend_architecture_outbox_collection [EXTRACTED 1.00]
- **Outbox relay delivery to idempotent handlers** — backend_app_outbox_relay, backend_architecture_lease_claiming, backend_architecture_outbox_collection, backend_architecture_audit_log_handler, backend_architecture_notification_handler, backend_architecture_retriage_handler, backend_architecture_dead_letter [EXTRACTED 1.00]
- **Google sign-in to session cookie flow** — backend_app_services_auth_service, backend_architecture_role_for_email, backend_architecture_user_repository, backend_app_core_security, backend_architecture_session_cookie, backend_architecture_get_current_user_optional [EXTRACTED 1.00]
- **Social platform brand logos (Bluesky, Discord, GitHub, X)** — icons_bluesky_icon, icons_discord_icon, icons_github_icon, icons_x_icon [INFERRED 0.85]

## Communities (70 total, 24 thin omitted)

### Community 0 - "Admin Dashboard UI"
Cohesion: 0.06
Nodes (65): recharts@^3.11.3, createComplaint(), devLogin(), getAuthConfig(), getComplaint(), getMe(), getStats(), listComplaints() (+57 more)

### Community 1 - "Citizen Track & Confirmation UI"
Cohesion: 0.13
Nodes (39): AiTriage(), CopyButton(), handleClick(), copyText(), DateTime(), FORMATS, parseDate(), ArrowRightIcon() (+31 more)

### Community 2 - "Domain Enums & Models"
Cohesion: 0.11
Nodes (14): ComplaintStatus, OutboxStatus, Role, Urgency, can_transition(), NotificationHandler, CamelModel, StatusHistoryEntry (+6 more)

### Community 3 - "API Routers & Schemas"
Cohesion: 0.09
Nodes (7): require_admin(), readiness(), ReadinessRead, _as_utc(), ErrorResponse, GoogleLoginRequest, UserRead

### Community 4 - "Unit of Work & DI"
Cohesion: 0.08
Nodes (6): get_current_user_optional(), get_db(), get_uow(), MongoUnitOfWork, UnitOfWork, _warn_degraded_once()

### Community 5 - "Login & Auth UI"
Cohesion: 0.20
Nodes (21): AuthPending(), GoogleSignInButton(), loadGoogleIdentity(), authErrorMessage(), isSafeNext(), loginPathFor(), postLoginPath(), RequireAdmin() (+13 more)

### Community 6 - "Complaint Service Core"
Cohesion: 0.14
Nodes (9): format_ticket_id(), ComplaintDocument, ComplaintRead, TriageState, CurrentUser, ComplaintService, work(), CreateOutcome (+1 more)

### Community 7 - "Frontend Package Config"
Cohesion: 0.09
Nodes (25): dependencies, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.7, devDependencies, oxlint@^1.94.0, @types/react@^19.3.0, @types/react-dom@^19.3.0 (+17 more)

### Community 9 - "App Shell & Error Boundary"
Cohesion: 0.15
Nodes (13): AdminDashboard, AdminFallback(), App(), ErrorBoundary, keysChanged(), CompassIcon(), Layout(), CHUNK_ERROR_PATTERNS (+5 more)

### Community 10 - "User Auth Service"
Cohesion: 0.14
Nodes (6): get_auth_service(), UserRepository, AuthConfigRead, UserDocument, UserLogin, AuthService

### Community 11 - "AI Triage Service"
Cohesion: 0.15
Nodes (12): department_for(), _build_prompt(), _call_mistral(), _content_to_text(), _fallback(), _get_client(), _parse(), Triage (+4 more)

### Community 12 - "Application Errors"
Cohesion: 0.15
Nodes (10): get_current_user(), AppError, ConcurrencyConflictError, ForbiddenError, IdempotencyKeyReusedError, InvalidIdempotencyKeyError, InvalidTransitionError, NotAuthenticatedError (+2 more)

### Community 13 - "Mongo Connection & Indexes"
Cohesion: 0.11
Nodes (6): _ensure_idempotency_indexes(), ensure_indexes(), get_database(), _idempotency_indexes(), MongoManager, supports_transactions()

### Community 14 - "Complaint Repository"
Cohesion: 0.15
Nodes (3): Document, ComplaintRepository, ComplaintFilters

### Community 15 - "Complaints API Endpoints"
Cohesion: 0.13
Nodes (5): create_complaint(), get_complaint(), list_complaints(), update_complaint_status(), ComplaintCreate

### Community 16 - "App Entry & Worker Boot"
Cohesion: 0.17
Nodes (3): setup_logging(), main(), run_worker()

### Community 18 - "Stats Aggregation"
Cohesion: 0.14
Nodes (4): get_stats(), ComplaintCounts, StatsRead, StatsService

### Community 19 - "Outbox Relay Mechanics"
Cohesion: 0.14
Nodes (4): make_worker_id(), retry_delay(), AuditLogHandler, NotificationHandler

### Community 20 - "Hackathon Plan & Tier 0"
Cohesion: 0.15
Nodes (14): Analytics Chart Row, Auto-Acknowledgement Message, Seed Realism + Demo Reset, Status Timeline (Tracking), Tamil / Multilingual Intake, Tier 0 Features (grab if ahead), Tier 3 Features (Ambitious), WhatsApp Bot Intake (+6 more)

### Community 21 - "Google Login & Roles"
Cohesion: 0.15
Nodes (7): AuthNotConfiguredError, InvalidGoogleTokenError, role_for_email(), _display_name(), verify_google_id_token(), domain/rules.role_for_email, repositories/user_repository.upsert_login

### Community 22 - "Session Tokens (JWT)"
Cohesion: 0.17
Nodes (5): create_session_token(), decode_session_token(), session_secret(), session_ttl_seconds(), SessionClaims

### Community 24 - "Design Doc & Agent Roster"
Cohesion: 0.17
Nodes (6): Complaint Data Model, CityVoice Design Doc, AdminDashboard, API Contract v1, Auth API Contract, CityVoice Agent Roster

### Community 25 - "Idempotency Repository"
Cohesion: 0.18
Nodes (3): MongoSession, IdempotencyKeyTakenError, IdempotencyRepository

### Community 26 - "Submit Form Flow"
Cohesion: 0.16
Nodes (10): Confirmation page, RequireAuth, EMPTY, EXAMPLES, friendlyError(), Submit(), handleSubmit(), TRIAGE_STEPS (+2 more)

### Community 27 - "CityVoice Product Overview"
Cohesion: 0.15
Nodes (6): Oxlint, React + Vite Template, index.html (#root), CityVoice, Mistral AI, NIRAL Hackathon 2026 (N-SG-12)

### Community 28 - "Layout & Icon Set"
Cohesion: 0.21
Nodes (11): InboxIcon(), ListIcon(), LockIcon(), LogOutIcon(), ShieldIcon(), Svg(), Avatar(), initialsFor() (+3 more)

### Community 29 - "Counters & Service Wiring"
Cohesion: 0.14
Nodes (3): get_complaint_service(), get_stats_service(), CounterRepository

### Community 30 - "Auth Endpoints & Cookies"
Cohesion: 0.22
Nodes (7): dev_login(), get_auth_config(), get_me(), logout(), sign_in_with_google(), clear_session_cookie(), set_session_cookie()

### Community 31 - "Event Handler Registry"
Cohesion: 0.20
Nodes (4): EventType, build_default_registry(), EventHandler, HandlerRegistry

### Community 33 - "Dependencies & CAS Writes"
Cohesion: 0.14
Nodes (12): ComplaintRepository, RetriageHandler, TriageStillUnavailableError, update_status (compare-and-set), Backend Python Dependencies, fastapi, google-auth, mongomock-motor (+4 more)

### Community 34 - "FastAPI Lifespan & Relay"
Cohesion: 0.24
Nodes (3): create_app(), lifespan(), OutboxRelay

### Community 35 - "Fault-Tolerance Failure Map"
Cohesion: 0.18
Nodes (4): AppError, get_idempotency_key, keyFor(body), useSubmitDraft

### Community 36 - "My Complaints API"
Cohesion: 0.21
Nodes (3): list_my_complaints(), Page, PageParams

### Community 38 - "Status Transitions & Collections"
Cohesion: 0.21
Nodes (11): can_transition(), ComplaintCreate, ComplaintRead, ComplaintService, idempotency_keys collection, counters.next_sequence(), outbox collection, outbox/unit_of_work.py (uow.run) (+3 more)

### Community 39 - "Submit Draft Autosave"
Cohesion: 0.35
Nodes (11): asString(), DRAFT_STORAGE_KEY, EMPTY_VALUES, fingerprintOf(), getStorage(), hasContent(), newIdempotencyKey(), readDraft() (+3 more)

### Community 41 - "Exception Handlers"
Cohesion: 0.47
Nodes (6): _app_error_handler(), _database_error_handler(), _error_body(), _http_error_handler(), register_exception_handlers(), _unhandled_error_handler()

### Community 43 - "Tier 1-2 Roadmap Features"
Cohesion: 0.25
Nodes (9): Auth (OTP + Officer Accounts), Duplicate / Cluster Detection, Notifications (Email/SMS/WhatsApp), Photo Analysis (Vision), Real-Time Dashboard (WebSocket), Role-Based Departments, SLA Tracking + Breach Alerts, Tier 1 Features (Phase 2) (+1 more)

### Community 45 - "Architecture & Flow Docs"
Cohesion: 0.32
Nodes (4): CityVoice Backend Architecture, Complaint Submission Flow, Track page, Fault-Tolerance Design & TODO

### Community 46 - "Triage Fallback & Circuit Breaker"
Cohesion: 0.48
Nodes (3): services/triage_service.py triage(), TriageProvider interface, mistralai

### Community 47 - "Vite Icon Sprite"
Cohesion: 0.33
Nodes (7): icons.svg Sprite Sheet (Vite starter social/docs icons), bluesky-icon (Bluesky butterfly logo), discord-icon (Discord controller logo), documentation-icon (document with code brackets, purple stroke), github-icon (GitHub Octocat logo), social-icon (person with star, purple stroke), x-icon (X / Twitter logo)

### Community 48 - "Seed Script"
Cohesion: 0.33
Nodes (3): get_settings(), main(), run_seed()

### Community 50 - "Auth Dependencies"
Cohesion: 0.40
Nodes (5): get_current_user, get_current_user_optional, require_admin, decode_session_token, get_current_user

### Community 51 - "Oxlint Config"
Cohesion: 0.33
Nodes (5): plugins, rules, react/only-export-components, react/rules-of-hooks, $schema

### Community 52 - "My Complaints Pager"
Cohesion: 0.60
Nodes (5): MyComplaints(), goTo(), retry(), showLoading(), Pager()

### Community 56 - "Transactional Outbox Deploy"
Cohesion: 0.50
Nodes (3): python -m app.outbox.worker, MongoDB Atlas, app.outbox.worker

### Community 57 - "Vite Favicon"
Cohesion: 0.67
Nodes (3): Frontend Favicon (favicon.svg), Vite Lightning-Bolt Logo (purple/blue gradient), Default create-vite Template Asset

## Knowledge Gaps
- **34 isolated node(s):** `Tier 3 Features (Ambitious)`, `Analytics Chart Row`, `Status Timeline (Tracking)`, `Photo Analysis (Vision)`, `SLA Tracking + Breach Alerts` (+29 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 311 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `outbox/unit_of_work.py (uow.run)` connect `Status Transitions & Collections` to `Repository Layer Base`, `Dependencies & CAS Writes`, `Transactional Outbox Deploy`?**
  _High betweenness centrality (0.365) - this node is a cross-community bridge._
- **Are the 29 inferred relationships involving `ComplaintService` (e.g. with `Settings` and `ConcurrencyConflictError`) actually correct?**
  _`ComplaintService` has 29 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Tier 3 Features (Ambitious)`, `Analytics Chart Row`, `Status Timeline (Tracking)` to the rest of the system?**
  _34 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Admin Dashboard UI` be split into smaller, more focused modules?**
  _Cohesion score 0.05663474692202462 - nodes in this community are weakly interconnected._
- **Why does `ComplaintService.create` connect `Status Transitions & Collections` to `Triage Fallback & Circuit Breaker`?**
  _High betweenness centrality (0.316) - this node is a cross-community bridge._
- **Are the 10 inferred relationships involving `ComplaintRepository` (e.g. with `RetriageHandler` and `ComplaintStatus`) actually correct?**
  _`ComplaintRepository` has 10 INFERRED edges - model-reasoned connections that need verification._
- **Should `Citizen Track & Confirmation UI` be split into smaller, more focused modules?**
  _Cohesion score 0.12941176470588237 - nodes in this community are weakly interconnected._