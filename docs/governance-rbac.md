# CityVoice — Tamil Nadu Governance Hierarchy & RBAC (Design)

**Status:** design, agreed in conversation 2026-12-03 · **Branch:** `feature/tn-governance-rbac`
**Replaces:** the flat `citizen` / `admin` model (`ADMIN_EMAILS` allowlist, every admin sees everything).
**Related:** [`design.md`](./design.md) · [`features.md`](./features.md) · [`backend-architecture.md`](./backend-architecture.md) · [`complaint-flow.md`](./complaint-flow.md)

---

## 1. Intent

Make CityVoice work the way the **Tamil Nadu government** actually works:

- A complaint reaches the **official who can actually fix it**: the field officer of the right **department** in the right **area**.
- Everyone **above that officer** can see it and act on it: district head → Head of Department → Secretary → Minister → Chief Minister.
- The **MLA of the constituency** where it happened can follow it, comment, and escalate.
- The organisation is **built by its own people**. The CM adds ministers, a minister adds secretaries, and so on down the chain, each only within their own departments and area.

```
            ┌──────────────── System Admin (technical) ─────────────────┐
            │ sets up the CM and the 234 MLA seats; repairs structure    │
            └──────────────┬──────────────────────────────┬──────────────┘
                           ▼                              ▼
              Chief Minister (all depts × state)    MLA – Saidapet (all depts × constituency)
               │  holds 11 departments directly      MLA – Velachery …   (watch · comment · escalate)
               ├── Minister – School Education
               │     └── Secretary – School Education
               │           └── HoD – Directorate of School Education
               │                 └── District officer – Chennai
               │                       └── Field officer – Saidapet
               ├── Secretary – Urban & Water Supply      (a CM-held department)
               │     └── HoD … └── District officer – Chennai └── Field officer – Saidapet
               └── Collector – Chennai (all depts × Chennai district)
```

## 2. Goals, non-goals, anti-goals

**Goals (v1)**
1. Each complaint is routed to a **position** by **department × area**, and it is never left unrouted.
2. **Visibility comes from scope:** you see every complaint your positions' scopes cover.
3. **Management is delegated down the tree:** you add, edit and remove positions only below yourself, and only inside your own scope.
4. **MLAs** watch their constituency's complaints, comment on them, and escalate them.
5. **Collectors** see every department's complaints in their district.
6. **Status changes** come only from the assigned position or someone above it in the chain.
7. **Positions, not people:** transferring an officer changes who sits in the seat, while the seat and its complaints stay put.
8. **Departments, topics and areas are configuration** (JSON files, like `ai_providers.json`), not code.

**Non-goals (v1)**: map coordinates or boundary polygons; ward- and local-body-level routing; time-limit-based automatic escalation; SMS/WhatsApp notifications; a Tamil-language UI; anything beyond Tamil Nadu. These are listed in [`features.md`](./features.md).

**Anti-goals (unacceptable, even if everything else works)**
- A complaint that **nobody** can see or act on.
- A user seeing complaints **outside their scope**, or a citizen seeing another citizen's complaint.
- Routing that breaks because one person left, was transferred, or was removed.
- Locking everyone out of the structure. The System Admin can always repair it.

## 3. Approaches considered

| | Approach | Verdict |
|---|---|---|
| **A** | **Scope-based positions.** Each position has `scope = departments × area`. Visibility is a scope match; the tree governs *who manages whom* and *escalation*. | **Chosen.** Collectors (all departments × district) and MLAs (all departments × constituency) fit without special cases, and visibility is a single indexed query. |
| B | Pure tree. You see complaints assigned anywhere below you. | Rejected: Collectors and MLAs aren't *above* field officers in the tree, so they would need exceptions everywhere. |
| C | A policy/rules engine (Casbin, OPA). | Rejected for v1: heavy, harder to explain, and A covers the rules. |

## 4. Core concepts

### 4.1 Departments (config: `backend/config/departments.json`)
```json
{ "id": "urban-water-supply", "name": "Urban and Water Supply", "nameTa": "…" }
```
- The list is seeded with the **Tamil Nadu Secretariat departments**. The official list is compiled from tn.gov.in during implementation and is **editable configuration**.
- **Held directly by the Chief Minister** (as you provided): Public · General Administration · Home · Police · Special Programme Implementation · Special Initiatives · Poverty Alleviation and Rural Indebtedness · Youth Welfare · Welfare of Children, Aged and Differently Abled Persons · Municipal Administration · Urban and Water Supply.
- "Held by the CM" isn't stored anywhere. It is **computed** as every department not assigned to a minister. When the CM gives a department to a minister, the CM stops holding it.

### 4.2 Areas (config: `backend/config/areas.json`)
- `state` (Tamil Nadu) → **38 districts** → **234 assembly constituencies**. Each constituency belongs to exactly one district.
- The full constituency list comes from the TN Chief Electoral Officer's data. **Demo minimum:** all 38 districts plus Chennai's 16 constituencies.
- The area model allows `ward` / `local-body` later without a redesign (see §11).

### 4.3 Complaint topics (config: `backend/config/complaint_topics.json`)
The AI picks a **topic** from a fixed list. The **department is derived** from the topic, never chosen freely by the AI, which keeps routing consistent and safe for the demo. **Proposed v1 topics** (to confirm):

| Topic | Department |
|---|---|
| Drinking water / water supply | Urban and Water Supply |
| Drainage & sewage | Urban and Water Supply |
| Garbage & sanitation | Municipal Administration |
| Street lights | Municipal Administration |
| City roads & potholes | Municipal Administration |
| Highways | Highways and Minor Ports |
| Electricity / power cuts | Energy |
| Schools | School Education |
| Hospitals & public health | Health and Family Welfare |
| Police, law & order, safety | Police |
| Ration shop / PDS | Co-operation, Food and Consumer Protection |
| Buses / public transport | Transport |
| Welfare of children, the elderly and differently abled people | Welfare of Children, Aged and Differently Abled Persons |
| Land, revenue & certificates | Revenue and Disaster Management |
| Other | General Administration |

*Known v1 limitation:* each topic maps to **one** department. In reality, water in a city goes to the urban water department, while water in a village goes through Rural Development. A per-topic `urban`/`rural` split is a later step (§11).

### 4.4 Positions (MongoDB collection `positions`)
A **position** is a seat in the hierarchy. A person *occupies* it.

```jsonc
{
  "_id": "pos_…",
  "kind": "FIELD_OFFICER",                // controls capabilities (§5)
  "title": "Assistant Engineer – Saidapet", // free text, shown in the UI
  "parentId": "pos_…",                    // null for CM and MLA seats (children of System Admin)
  "ancestors": ["pos_cm", "pos_min", …],  // ordered root→parent: fast "is X above Y" and subtree queries
  "scope": {
    "departments": ["urban-water-supply"],  // or ["*"] = all departments
    "area": { "level": "constituency", "code": "AC-022" } // state | district | constituency
  },
  "occupant": { "email": "ae.saidapet@…", "userId": "…|null", "since": "…" } | null,  // null = vacant
  "occupancyHistory": [ { "email": "…", "from": "…", "to": "…" } ],
  "createdBy": "userId", "createdAt": "…", "active": true
}
```

**Position kinds and where each can be created:**

| Kind | Typical scope | Created by (parent kind) | Can create below it |
|---|---|---|---|
| `CHIEF_MINISTER` | `* × state` | System Admin (exactly one) | MINISTER, CHIEF_SECRETARY, SECRETARY, COLLECTOR |
| `MINISTER` | `[their depts] × state` | CM | SECRETARY |
| `CHIEF_SECRETARY` *(optional)* | `* × state` | CM | SECRETARY, COLLECTOR |
| `SECRETARY` | `[dept] × state` | CM, Minister, Chief Secretary | HOD |
| `HOD` | `[dept] × state` | Secretary | DISTRICT_OFFICER, FIELD_OFFICER |
| `COLLECTOR` | `* × district` | CM, Chief Secretary | none (v1) |
| `DISTRICT_OFFICER` | `[dept] × district` | HoD | FIELD_OFFICER |
| `FIELD_OFFICER` | `[dept] × district or constituency` | HoD, District officer | none |
| `MLA` | `* × constituency` | System Admin (one per constituency) | none |

**Rules for adding people:**
1. **Below yourself only:** a new position's parent is one of *your* positions, or a position in your subtree.
2. **Scope can only narrow:** `child.departments ⊆ parent.departments`, and `child.area` must lie within `parent.area`.
3. **One minister per department:** a department can belong to at most one MINISTER position.
4. **Kinds must follow the table above,** so a field officer can't create a minister.
5. **Editing and removing:** you can edit, vacate or remove positions **in your subtree only**. Removing a position re-attaches its children to its parent, which keeps rule 2 true automatically, and re-routes its open complaints (§6.3).
6. **The System Admin** can do all of the above anywhere, and is the only one who can create the CM and MLA seats.

### 4.5 People and roles
- **Sign-in is unchanged:** Google, with an httpOnly session cookie.
- **Roles are derived** from what you hold, not stored:
  - `system_admin` if the email is in `ADMIN_EMAILS`.
  - `official` if the email occupies one or more active positions.
  - `citizen` otherwise.
  - One person can be all three. For example, a minister is also the MLA of their constituency, so they hold two positions.
- **Joining:** a parent creates a position with an occupant email. The person gets it the **first time they sign in** with that (verified) Google email, with no separate invite flow.
- **Positions are looked up on every request** (with a short cache), so a new or removed position takes effect **without signing in again**. The session token only carries identity.
- **Multiple positions:** permissions are the union of all of them. The UI has an **"Acting as"** selector, so each action records which position took it.
- **Citizens** are unchanged: they see only their own complaints.

## 5. Permissions

`S(p)` is the scope of position `p`. A complaint `c` is **in scope** when `c.department ∈ S(p).departments` (or `*`) and `c.area` lies inside `S(p).area`.

| Action | Who may do it |
|---|---|
| View complaint | Owner (citizen); any position with `c` in scope |
| Comment (officials-only thread) | Any position with `c` in scope, including MLA and Collector |
| **Change status** | The **assigned position**, or any position that is an **ancestor of the assigned position** in the tree |
| Escalate | Any position with `c` in scope, not counting the assignee itself |
| Reassign (to another position in your subtree whose scope covers `c`) | Assigned position's ancestors |
| Transfer department (the AI got it wrong) | Assigned position, its ancestors |
| Manage positions | Holder of an ancestor position (§4.4); System Admin |
| Manage CM / MLA seats, config files | System Admin |
| View complaints | **System Admin: no** (structure only; privacy) |

- Status transitions stay as today: New → In Progress → Resolved, plus reopen, enforced by the existing compare-and-set update.
- Because Collectors and MLAs are **not ancestors** of field officers, they **can't change status**. They comment and escalate, as agreed.

## 6. Complaint routing

### 6.1 At submission
1. The citizen picks **District → Constituency** from dropdowns (new required fields), and writes the description as today.
2. The AI chain picks a **topic**, and the **department** is derived from it.
3. **Pick the assigned position:**
   - Candidates are the **active positions in the department chain** (HoD, District officer, Field officer, Secretary, Minister, CM; not MLA or Collector) whose scope covers *department × constituency*.
   - The **most specific** wins: constituency over district over state, then the deepest in the tree, then the oldest.
   - A **vacant** position can still be assigned. Its parent sees a "vacant seat" warning (positions, not people).
   - **Final fallback:** the minister holding the department, or else the CM, who covers everything. **A complaint is never unrouted.**
4. **Store on the complaint:**
   - `departmentId`, `topic`, `districtCode`, `constituencyCode`
   - `assignedPositionId`, and `assignedPath` (the assignee's ancestors plus itself, for fast "above me" checks)
   - `mlaPositionId` (the MLA of that constituency)
5. Everything above runs **inside the existing transaction**, together with the `complaint.created` outbox event, whose payload gains `assignedPositionId` and `mlaPositionId`.

### 6.2 Who sees it immediately
The assigned officer and their chain via `assignedPath`, the Collector via scope (all departments × district), and the MLA via scope (all departments × constituency).

### 6.3 Re-routing (outbox-driven)
- When a position is **created, removed or has its scope changed**, an `org.position_changed` event is emitted. A handler **recomputes the assignment** for open complaints in the affected scope.
- This is idempotent and uses the same algorithm as §6.1.
- Example: a new Field officer for Saidapet automatically picks up the open Saidapet water complaints that were sitting with the Chennai district officer.
- **Reassignment and department transfer** (manual) record an activity entry and emit `complaint.reassigned`.

### 6.4 Escalation
- **Escalating** sets `escalation = { level, byPositionId, at, note }` and marks the complaint **"Escalated"** for the assignee's **parent**. It appears at the top of their queue with a badge.
- Each further escalation moves **one level up**. The audit log records everything.
- Time-limit-based **automatic** escalation is a later step (§11). The data model already supports it.

## 7. Data model changes (summary)

| Collection | Change |
|---|---|
| `positions` | **New** (§4.4). Indexes: `ancestors`, `parentId`, `occupant.email`, `(kind, scope.area.code)`, unique `(kind, scope.area.code)` for MLA, unique CM |
| `complaints` | + `topic`, `departmentId`, `districtCode`, `constituencyCode`, `assignedPositionId`, `assignedPath[]`, `mlaPositionId`, `escalation`. Indexes: `(departmentId, districtCode, createdAt)`, `(constituencyCode, createdAt)`, `(assignedPath, status)` |
| `complaint_comments` | **New**: `{ticketId, authorUserId, actingPositionId, body, createdAt}`, officials-only |
| `users` | `role` field removed (derived); keeps identity |
| `outbox` events | + `org.position_changed`, `complaint.reassigned`, `complaint.escalated`, `complaint.commented` |

**Scoped visibility query:** each of the user's positions contributes one `$or` clause:

`{ departmentId ∈ S.departments (omitted when "*"), <areaField> = S.area.code }`

where `<areaField>` is `districtCode` or `constituencyCode` (omitted at state level). This makes **list, stats and the dashboard automatically scoped** to what the user is allowed to see.

## 8. API (v1 additions and changes)

```
GET  /api/v1/ref/departments | /ref/districts | /ref/constituencies?district=   (public, for dropdowns)
GET  /api/v1/auth/me                     -> + positions[], isSystemAdmin
GET  /api/v1/org/tree                    -> my subtree(s); System Admin: whole tree
POST /api/v1/org/positions               -> create a child position   (scope/kind rules, §4.4)
PATCH/DELETE /api/v1/org/positions/{id}  -> edit / vacate / remove     (subtree only)
POST /api/v1/admin/chief-minister | /admin/mlas        (System Admin)

POST /api/v1/complaints                  -> + districtCode, constituencyCode (required)
GET  /api/v1/complaints                  -> scoped by the caller's positions (§7); filters + "assigned to me" | "escalated to me"
PATCH /api/v1/complaints/{id}            -> status (assignee or ancestor only, §5)
POST /api/v1/complaints/{id}/comments | /escalate | /reassign | /transfer-department
GET  /api/v1/stats                       -> scoped the same way
```
Errors reuse `{detail, code}`. New codes: `OUT_OF_SCOPE`, `INVALID_POSITION_KIND`, `DEPARTMENT_ALREADY_HELD`, `POSITION_HAS_CHILDREN` (only where reparenting isn't allowed).

## 9. Screens (text sketches)

```
Submit (citizen)                     Official dashboard
┌──────────────────────────────┐    ┌────────────────────────────────────────────────┐
│ District     [Chennai     ▾] │    │ Acting as: [Collector – Chennai ▾]   👤 Name    │
│ Constituency [Saidapet    ▾] │    │ Scope: All departments · Chennai district       │
│ Location     [Jones Road   ] │    │ ┌Total┐┌Critical┐┌Escalated to me┐┌Vacant seats┐│
│ Describe it  [............ ] │    │ Tabs: Assigned to me | My scope | Escalated     │
│        (Tamil or English)    │    │ CV-1042 Water · Saidapet · AE Saidapet · 🔴 …   │
└──────────────────────────────┘    └────────────────────────────────────────────────┘

My team (org tree)                    Complaint detail (official)
┌──────────────────────────────┐    ┌────────────────────────────────────────────────┐
│ ▾ Minister – School Educ.    │    │ CV-1042 · Urban & Water Supply · Saidapet       │
│   ▾ Secretary – School Educ. │    │ Assigned: AE – Saidapet  (path: CM › … › AE)    │
│     ▸ HoD – DSE   [+ Add ▾]  │    │ MLA: Saidapet MLA (watching)                    │
│ [+ Add position]             │    │ [Status ▾] [Escalate] [Reassign] [Transfer dept]│
│  kind · title · depts ⊆ mine │    │ Officials' thread: comments …                   │
│  area ⊆ mine · occupant email│    └────────────────────────────────────────────────┘
└──────────────────────────────┘
System Admin: set the CM · MLA seats per constituency (table) · repair the tree
```

## 10. Migration & demo data
- `ADMIN_EMAILS` now means **System Admin**. The old flat `admin` role is removed.
- **Existing complaints** have no area. They map from the old category to the new topic and department through a fixed table, get `districtCode`/`constituencyCode = null`, and are routed to the **state level** (HoD, or else the minister, or else the CM).
- **The demo seed is rebuilt:**
  - CM, plus the 11 CM-held departments.
  - 2–3 ministers (e.g. School Education, Health).
  - Secretary and HoD for Urban and Water Supply and for School Education.
  - Collector – Chennai.
  - District officers and field officers for Saidapet and Velachery.
  - MLA seats for a few Chennai constituencies.
  - 15–20 complaints spread across them.
- Seeded occupant emails are placeholders. For the demo, the System Admin re-points them to real Google accounts, e.g. your two admin emails as CM and as a field officer.

## 11. Later (designed for, not built in v1)
- **Ward and local-body areas** (corporation zones and wards, panchayats), with urban/rural topic → department splits.
- **Time-limit-based auto-escalation** up `assignedPath`, with breach alerts.
- **Notifications** (email, SMS, WhatsApp) through outbox handlers: to the assignee, to the MLA, and to the citizen on status change.
- **Public updates** visible to the citizen, alongside the officials-only thread.
- **Constituency inferred from map coordinates;** a Tamil-language UI.

## 12. Decisions log
| # | Decision | By |
|---|---|---|
| 1 | The MLA watches, comments and escalates, but does not resolve. The department's field officer for the area resolves. | User (agreed) |
| 2 | Area is chosen with District → Constituency dropdowns. | User (agreed) |
| 3 | The System Admin (`ADMIN_EMAILS`) sets up the CM and MLAs and repairs the structure, and has no access to complaints. | User (agreed) |
| 4 | People can be added only below yourself and within your scope; a parent can remove its subtree. | User (agreed) |
| 5 | Positions, not people; occupancy history is kept. | User (agreed) |
| 6 | The Collector sees every department in their district. | User (agreed) |
| 7 | Status changes come only from the assignee or its ancestors. | User (agreed) |
| 8 | The real TN department list and the topic → department mapping are configuration. | User (agreed) |
| 9 | Scope-based positions (approach A). | Coordinator's call |
| 10 | The officials' comment thread is not visible to citizens in v1. | Coordinator's call |
| 11 | Removing a position re-attaches its children to its parent and re-routes its complaints. | Coordinator's call |
| 12 | An optional Chief Secretary position; by default Collectors sit under the CM. | Coordinator's call |
