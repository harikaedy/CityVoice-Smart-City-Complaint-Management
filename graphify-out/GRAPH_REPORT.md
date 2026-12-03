# Graph Report - docs  (2026-12-03)

## Corpus Check
- Corpus is ~3,313 words - fits in a single context window. You may not need a graph.

## Summary
- 59 nodes · 100 edges · 7 communities (6 shown, 1 thin omitted)
- Extraction: 90% EXTRACTED · 10% INFERRED · 0% AMBIGUOUS · INFERRED: 10 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6

## God Nodes (most connected - your core abstractions)
1. `AI Triage Mechanism` - 10 edges
2. `Complaint Data Model` - 8 edges
3. `Admin Dashboard Screen` - 7 edges
4. `Task 3: Complaints API` - 7 edges
5. `POST /complaints` - 6 edges
6. `Chosen Approach B (React+FastAPI+Mongo+Mistral)` - 6 edges
7. `Tier 0 Features (grab if ahead)` - 6 edges
8. `CityVoice Platform` - 5 edges
9. `Citizen (Actor)` - 5 edges
10. `Tier 2 Features (Productionizing)` - 5 edges

## Surprising Connections (you probably didn't know these)
- `Photo Analysis (Vision)` --references--> `Complaint Data Model`  [INFERRED]
  docs/features.md → docs/design.md
- `Tier 0 Features (grab if ahead)` --references--> `CityVoice Platform`  [INFERRED]
  docs/features.md → docs/design.md
- `Task 5: Citizen Frontend` --implements--> `Landing Screen`  [EXTRACTED]
  docs/superpowers/plans/2026-12-03-cityvoice.md → docs/design.md
- `Status Timeline (Tracking)` --conceptually_related_to--> `Track Status Screen`  [EXTRACTED]
  docs/features.md → docs/design.md
- `Analytics Chart Row` --conceptually_related_to--> `Admin Dashboard Screen`  [INFERRED]
  docs/features.md → docs/design.md

## Hyperedges (group relationships)
- **Citizen Flow Screens** — docs_design_landing, docs_design_submit_form, docs_design_confirmation, docs_design_track_status [EXTRACTED 1.00]
- **CityVoice Tech Stack Layers** — docs_design_react_vite, docs_design_fastapi, docs_design_mongodb, docs_design_mistral_api, docs_design_recharts [EXTRACTED 1.00]
- **Test-Driven Backend Tasks** — plan_task1_scaffold, plan_task2_triage, plan_task3_complaints_api, plan_task4_stats_seed [EXTRACTED 1.00]

## Communities (7 total, 1 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.20
Nodes (11): Mistral API (mistral-small-latest), Auto-Acknowledgement Message, Seed Realism + Demo Reset, Status Timeline (Tracking), Tamil / Multilingual Intake, Tier 0 Features (grab if ahead), Tier 3 Features (Ambitious), WhatsApp Bot Intake (+3 more)

### Community 1 - "Community 1"
Cohesion: 0.33
Nodes (7): CORS (FastAPI), FastAPI (Python), MongoDB Atlas, Motor / PyMongo, React (Vite), Vite Dev Proxy, Task 1: Scaffold + DB + CORS + Proxy

### Community 2 - "Community 2"
Cohesion: 0.39
Nodes (9): Complaint Data Model, GET /complaints/{ticketId}, GET /complaints (list), GET /stats, PATCH /complaints/{ticketId}, POST /complaints, Ticket ID (CV-####), Frontend API Client (client.js) (+1 more)

### Community 3 - "Community 3"
Cohesion: 0.25
Nodes (9): Auth (OTP + Officer Accounts), Duplicate / Cluster Detection, Notifications (Email/SMS/WhatsApp), Photo Analysis (Vision), Real-Time Dashboard (WebSocket), Role-Based Departments, SLA Tracking + Breach Alerts, Tier 1 Features (Phase 2) (+1 more)

### Community 5 - "Community 5"
Cohesion: 0.47
Nodes (6): Admin / Officer (Actor), Admin Dashboard Screen, CityVoice Platform, Recharts, Analytics Chart Row, Task 6: Admin Dashboard

### Community 6 - "Community 6"
Cohesion: 0.53
Nodes (6): Citizen (Actor), Confirmation Screen, Landing Screen, Submit Form Screen, Track Status Screen, Task 5: Citizen Frontend

## Knowledge Gaps
- **4 isolated node(s):** `Motor / PyMongo`, `Tier 3 Features (Ambitious)`, `SLA Tracking + Breach Alerts`, `Notifications (Email/SMS/WhatsApp)`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 5 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AI Triage Mechanism` connect `Community 4` to `Community 0`, `Community 2`, `Community 5`?**
  _High betweenness centrality (0.393) - this node is a cross-community bridge._
- **What connects `Motor / PyMongo`, `Tier 3 Features (Ambitious)`, `SLA Tracking + Breach Alerts` to the rest of the system?**
  _4 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Why does `Complaint Data Model` connect `Community 2` to `Community 3`, `Community 4`?**
  _High betweenness centrality (0.358) - this node is a cross-community bridge._
- **Why does `Chosen Approach B (React+FastAPI+Mongo+Mistral)` connect `Community 1` to `Community 0`, `Community 5`?**
  _High betweenness centrality (0.247) - this node is a cross-community bridge._