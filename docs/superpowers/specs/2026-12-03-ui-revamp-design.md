# CityVoice — UI/UX Revamp Design

**Status:** draft for approval · **Branch:** `feature/ui-revamp` (from `develop` @ 4944c6b) · **Date:** 2026-12-03
**Related:** [`../../design.md`](../../design.md) · [`../../features.md`](../../features.md) · [`../../future/governance-rbac.md`](../../future/governance-rbac.md) · [`../../backend-architecture.md`](../../backend-architecture.md)

---

## 1. Intent & why

Rebuild CityVoice's interface from scratch, so that it:
- **looks and feels like a premium SaaS product**,
- **impresses judges in the demo**, and
- **removes everything that irritates users along the way.**

The user's three complaints about today's UI are:
1. **Navigation is confusing.** There's one top bar with every link, and it's hard to know where you are.
2. **It looks plain and dated,** with a weak visual hierarchy.
3. **There are too many steps:** separate pages for submit, confirmation and track, and sign-in before anything else.

Light and dark themes are required, and the default must **follow the device**.

**Success means:** a judge picks up a phone or opens the laptop, reports a complaint in Tamil or English in a few seconds without hunting for anything, sees the AI categorise it instantly, and then watches it land on a polished official dashboard. It works in both themes and both languages.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A new visual system, **"Indigo Night"**, in light and dark, defaulting to the device theme, with a sun/moon toggle.
2. New navigation:
   - Citizens: **mobile bottom tabs**, and a slim top bar on desktop.
   - Officials: a **collapsible sidebar** workspace.
3. **One-screen reporting** with an AI preview before submitting. Sign-in is **only asked for at submit**, and the draft is never lost.
4. Location by **GPS, map pin, typed text, or a pasted Google Maps link**.
5. **Tracking inside "Mine":** a detail view with the live timeline, plus a shareable read-only link.
6. An **in-app notification bell**, and toasts for every action.
7. A full **English ⇄ தமிழ்** interface.
8. Officials get an **overview dashboard** where complaints open in a **side drawer**, with no page jumps.
9. WCAG 2.2 AA in both themes, keyboard support, and respect for reduced-motion settings.

**Non-goals (this project)**
- The governance hierarchy screens. They stay parked in [`future/governance-rbac.md`](../../future/governance-rbac.md), but the shell reserves space for them (§6.3).
- PWA/offline mode, push notifications, voice input.
- Kanban or inbox layouts for officials.
- Native apps.

**Anti-goals (a failure even if it ships)**
- **Losing work:** a citizen loses a typed complaint at any point (sign-in, error, reload).
- **A theme flash:** the wrong theme shows on load, or something is unreadable in one theme.
- **Spending the AI quota:** the live preview uses up the free AI allowance, or makes submitting slower.
- **A pretty but slower app:** more taps or page loads than today for any core task.
- **Half a translation:** the Tamil toggle leaves English strings behind on core flows.

## 3. Constraints

- **Frontend:** React 19, Vite 8, react-router 7. The **backend API stays v1-compatible**; this design only *adds* endpoints and fields (§11).
- **The demo runs from `localhost:5173`** or an https dev tunnel. GPS needs a secure context: https, or localhost.
- **Free AI quota:** Groq allows about 1,000 requests/day, plus the Gemini and Mistral free tiers.
- **OpenStreetMap Nominatim usage policy:** at most 1 request/second, a valid application User-Agent, and caching.
- **Performance budget:**
  - The citizen first load stays **≤ 150 kB gzip** of JS. It's 97 kB today.
  - Map, charts and the official workspace load **lazily**.

## 4. Approaches considered

| | Approach | Verdict |
|---|---|---|
| **A** | **Tailwind CSS v4 + shadcn/ui** (Radix primitives, copied into the repo) + **lucide-react** icons + **Motion** + **react-i18next** + **sonner** (toasts) + **cmdk** (command palette) + **react-leaflet** (map, lazily loaded) | **Chosen (user).** This is the stack behind the Linear/Vercel look. Accessible drawers, dialogs, menus, command palette and toasts come ready-made, and dark mode is driven by CSS variables. Every page is rebuilt, which a full redesign requires anyway. |
| B | Keep plain CSS and hand-build every component | Rejected: drawers, menus, palette and toasts would be hand-made, which is slower to build and riskier for accessibility. |
| C | MUI / Mantine / Ant Design | Rejected: hard to escape the generic look, and it fights the Indigo Night aesthetic. |

## 5. Visual system — "Indigo Night"

### 5.1 Colour tokens
These are semantic CSS variables. Tailwind maps to them, and **no component uses raw hex values**. The values are taken from the approved mockup.

| Token | Light | Dark |
|---|---|---|
| `--background` | `#fafafa` | `#09090b` |
| `--surface` (cards) | `#ffffff` | `#131316` |
| `--sidebar` | `#f4f4f5` | `#0c0c0f` |
| `--border` | `#e4e4e7` | `#27272a` |
| `--foreground` | `#18181b` | `#fafafa` |
| `--muted-foreground` | `#71717a` | `#a1a1aa` |
| `--primary` | `#6366f1` | `#818cf8` |
| `--primary-gradient` | `#6366f1 → #8b5cf6` | `#6366f1 → #a855f7` |
| `--primary-soft` / `--primary-text` | `#eef2ff` / `#4f46e5` | `rgba(99,102,241,.15)` / `#a5b4fc` |
| `--glow` | `rgba(99,102,241,.35)` | `rgba(129,140,248,.45)` |
| `--critical` / bg | `#dc2626` / `#fef2f2` | `#f87171` / `rgba(248,113,113,.12)` |
| `--warning` / bg | `#d97706` / `#fffbeb` | `#fbbf24` / `rgba(251,191,36,.12)` |
| `--success` / bg | `#16a34a` / `#f0fdf4` | `#4ade80` / `rgba(74,222,128,.12)` |

- Urgency colours: Critical → `critical`, High → `warning`, Low → `success`. Status colours: New → `primary`, In Progress → `warning`, Resolved → `success`.
- Every text/background pair meets **WCAG AA** in both themes, and this is checked during the build.

### 5.2 Typography
- **Latin:** Geist (400/500/600/700). **Tamil:** Noto Sans Tamil (400/600/700). Both load from Google Fonts with `display=swap`; Tamil loads **only when the language is ta**.
- **Ticket IDs and numbers:** Geist Mono, with tabular figures on KPIs.
- **Type scale:** 12 · 13 · 14 (body) · 16 · 20 · 24 · 30 · 36. Headings use `-0.02em` tracking.
- Tamil gets **+1 step** of line-height so it doesn't feel cramped.

### 5.3 Shape, depth, motion
- **Radius:** 8 for inputs and buttons, 12 for cards, 16 for sheets.
- **Depth:**
  - Light theme: a hairline border plus a subtle shadow.
  - Dark theme: borders only, plus the `--glow` on primary actions.
- **Motion: "balanced".**
  - Durations: 150 ms for hovers and presses, 200–250 ms for drawers, sheets and page transitions.
  - Easing: `cubic-bezier(.2,.8,.2,1)`.
  - KPI numbers count up, and skeleton placeholders shimmer while loading.
  - **`prefers-reduced-motion` turns all of it off.**
- **Icons:** lucide-react only, with a 1.75 stroke.

### 5.4 Theme behaviour
- An **inline script in `index.html`** sets `class="dark"` before the first paint, so there's **no flash**. The rule is: the stored choice if any, else the device's `prefers-color-scheme`.
- **Until the user uses the toggle, the app follows device changes live** through a `matchMedia` listener.
- **The ☀/☾ toggle** (in the top bar or sidebar) flips the theme and stores it in `localStorage['cv-theme']`. *My call:* the Me page and the command palette also offer **"Use device theme"**, so a stored choice can be undone.
- **Charts read the CSS variables at render time and redraw when the theme changes.** This replaces today's hard-coded `chartColors.js`.

## 6. Navigation & information architecture

### 6.1 Citizen (mobile-first)

```
Mobile                                   Desktop (≥ 1024 px)
┌─────────────────────────┐              ┌──────────────────────────────────────────────┐
│ ▣ CityVoice   EN/த ☾ 🔔 👤│              │ ▣ CityVoice  Home  Mine   [⌘K Search] EN/த ☾ 🔔 👤│
│                          │              │                                              │
│        page              │              │                 page (max 1100px)            │
│                          │              │                                              │
├──────┬──────┬──────┬─────┤              └──────────────────────────────────────────────┘
│ Home │Report│ Mine │ Me  │
└──────┴──────┴──────┴─────┘
```
| Route | Page | Notes |
|---|---|---|
| `/` | **Home (action-first)** | A greeting, the **smart report box inline**, and "Your complaints" below. Signed-out visitors see the same page; the greeting becomes the tagline plus live city stats. |
| `/report` | Report | The same smart-box component, full-screen. The "Report" tab opens it. |
| `/mine` | Mine | The list of your complaints with status filters. Signed-out visitors get a prompt to sign in. |
| `/mine/:ticketId` | Complaint detail | Live timeline, AI triage card, location map, share link |
| `/me` | Me | Profile, language, theme (incl. "use device"), sign out |
| `/s/:token` | Public shared view | Read-only status and timeline; no sign-in needed |
| `/login` | Sign in | Officials and direct links only. Citizens sign in through the submit dialog. |

**Old routes redirect:** `/submit` → `/report`, `/track?id=X` → `/mine/X`, `/my-complaints` → `/mine`, `/confirmation` → `/mine`.

### 6.2 Officials (desktop-first)

```
┌────────────┬──────────────────────────────────────────────────────────────────┐
│ ▣ CityVoice│ Overview                               [⌘K Search]  EN/த ☾ 🔔 👤 │
│            ├──────────────────────────────────────────────────────────────────┤
│ ◫ Overview │ ┌Total┐ ┌Critical┐ ┌In progress┐ ┌Resolved┐   (count-up)          │
│ ☰ Complaints│ ┌ by category (bars) ────────┐ ┌ by status (donut) ┐            │
│ ◔ Analytics│ Filters: status · urgency · category · search                    │
│            │ Table ─ click a row ─────────────────────────────►┌ Drawer ──────┐│
│ ── later ──│                                                    │ CV-1042 …    ││
│ ⚑ Escalated│                                                    │ status ▾     ││
│ 👥 Team    │                                                    │ timeline     ││
│  «         │                                                    └──────────────┘│
└────────────┴──────────────────────────────────────────────────────────────────┘
```
- **Routes:** `/admin` (Overview), `/admin/complaints` (full-height table with filters), `/admin/analytics` (the charts, larger).
- **Filters, sort, page and the open drawer are in the URL**, so a view can be shared and survives a reload.
- **On mobile**, the sidebar becomes a sheet and the drawer becomes a full-height sheet.

### 6.3 Reserved for the parked governance design
The sidebar keeps slots for **Escalated** and **Team**, and the top bar keeps a slot for an **"Acting as"** switcher. They're hidden until that work lands, so nothing in the shell needs redesigning later.

### 6.4 Command palette (⌘K / Ctrl K / `/`)
Everyone can:
- Jump to a ticket by typing its ID.
- Go to Home, Mine or Report.
- Toggle the theme, switch language, sign out.

Officials can also jump to Overview, Complaints or Analytics, and filter by status or urgency. The palette is built on `cmdk` and loaded lazily.

## 7. Key flows

### 7.1 Report: "one smart box"
```
┌─ What's wrong? ───────────────────────────────────────────┐
│ ┌───────────────────────────────────────────────────────┐ │
│ │ Sewage overflowing near the school gate for 3 days…   │ │  ← autosaved draft
│ └───────────────────────────────────────────────────────┘ │
│ 📍 Jones Road, Saidapet  [Use my location] [Pick on map] [Paste Maps link] │
│ ✨ AI preview: Drainage & Sewage · 🔴 Critical → Public Health Dept  (from Groq) │
│ Photo link (optional) ▸                                    [ Submit report → ] │
└───────────────────────────────────────────────────────────┘
```
1. **Description:** at least 10 characters, with a live counter. A Tamil/English hint is shown. It autosaves to `sessionStorage` (the existing `useSubmitDraft` hook is kept).
2. **Location:** see §7.3. The location field shows the resolved area name, and the coordinates are kept when available.
3. **AI preview (§10):** after a **1.2 s pause** in typing, once the description has **≥ 20 characters**, a small preview card animates in. It shows topic, urgency, department and which AI provider answered. If the preview fails, the card says *"AI will categorise it right after you submit"*, and nothing blocks the citizen.
4. **Submit:**
   - **Signed in:** it submits immediately with the existing Idempotency-Key, plus the `previewId` (so there's no second AI wait).
   - **Signed out:** a **sign-in dialog** opens over the form with the Google button. After a successful sign-in it **auto-submits** the same draft and key. If the dialog is closed, the draft stays.
5. **Success:** instead of a separate Confirmation page, the box turns into a **success card**:
   - the ticket ID (copyable), the AI result, and a "Track it" link to `/mine/:id`
   - a "Share" button
   - a confetti-free subtle check animation
   - **"Report another"** resets the box.

### 7.2 Mine & complaint detail
- **Mine:** a list of cards (ticket, summary, topic, urgency, status, time ago), with filter chips (All / Open / Resolved) and search. Loading shows skeletons; an empty state invites you to report.
- **Detail view:**
  - A header with the ticket and status.
  - A **live timeline** (New → In Progress → Resolved, with timestamps). While triage is pending, it re-checks every 15 s, as today.
  - The AI triage card, and a **mini map** if coordinates exist.
  - A **Share** menu: create a link, copy it, revoke it.
- **Public share page** `/s/:token`: shows only the ticket ID, topic, urgency, status, the timeline and the area name. It never shows the description owner or the exact coordinates. *My call:* coordinates are rounded to 2 decimals (about 1 km) on public pages.

### 7.3 Location input (four ways)
| Way | How it works |
|---|---|
| **Use my location** | `navigator.geolocation` (needs https or localhost) → lat/lng → **reverse geocode** (backend, §11) → area name. Shows an accuracy hint, and a friendly message if permission is denied. |
| **Pick on map** | A sheet with **react-leaflet** and OpenStreetMap tiles (loaded lazily), centred on GPS or Chennai. Drop or drag a pin → reverse geocode. |
| **Type it** | Free text, with **recent places** remembered (`localStorage`, last 5). |
| **Paste a Google Maps link** | The citizen pastes into the location field (or the dedicated button). The frontend detects a Maps URL and the **backend extracts the coordinates**, then reverse-geocodes them. |

**Supported Google Maps link formats** (parsed server-side, *my call*):
- `…/@13.0213,80.2231,17z` — the `@lat,lng`
- `…!3d13.0213!4d80.2231` — the place-data form
- `…?q=13.0213,80.2231`, `?query=`, `?ll=`, `?daddr=`
- **Short links** `maps.app.goo.gl/…` and `goo.gl/maps/…`: the backend follows up to 5 redirects, **only to google.com / goo.gl hosts**, with a 3 s timeout (SSRF-safe), and then parses the final URL.
- Validation: the coordinates must be valid. A point **outside Tamil Nadu's bounding box** gives a soft warning, not a block.

**Stored on the complaint** (new optional fields):
- `coordinates: {lat, lng}`
- `locationSource: "gps" | "map" | "maps_link" | "text"`
- `location` stays the human-readable text.

### 7.4 Sign-in
- **Citizens are asked only at submit,** in the dialog from §7.1.
- **Mine and Me** show an inline "Sign in to see your complaints" card, not a redirect.
- `/login` stays for officials and for deep links that need auth. A **Google One Tap** prompt is *not* used.
- **After sign-in, people land on:**
  - Officials (admins): `/admin`.
  - Citizens: back where they were. If the sign-in was triggered by submitting, the pending submit completes.

### 7.5 Notifications
- **The 🔔 bell** in the top bar shows an unread count (it hides at 0). Opening it shows the latest 20 notifications: unread first, with relative times. Clicking one opens the complaint. There's a **Mark all read** button.
- **What creates a notification:**
  - **Citizen:** when their complaint's status changes, or when AI re-triage completes ("CV-1042 categorised as Drainage & Sewage").
  - **Admins/officials:** when a new **Critical** complaint arrives. *My call*: all new complaints would be too noisy.
- **Delivery:** polling `GET /notifications/unread-count` every 30 s, and whenever the tab regains focus. The list itself loads only when the bell is opened.
- **Toasts (sonner):** every action confirms or fails with a short toast, e.g. "Status updated · Undo".
  - **Undo** is offered for **status changes for 6 s**: it sends the reverse transition if it's allowed.
  - Errors show what to do next.

## 8. Friction rules (apply everywhere)
1. **Never lose input:** drafts autosave; errors keep form contents; sign-in resumes the action.
2. **No full-page spinners:** skeletons for lists and cards, and inline spinners only inside the element that's busy.
3. **Optimistic updates** for status changes, mark-read and revoking share links, with rollback and a toast on failure.
4. **Validate on blur and on submit,** never on every keystroke. Error text sits under the field. Focus moves to the first error.
5. **The URL holds view state** (filters, tabs, the open drawer), so back/forward works.
6. **Confirm only destructive actions** (revoking a share link, sign out with an unsent draft). Everything else is undoable or harmless.
7. **Every empty state has a next action;** every error has a retry.
8. **Keyboard:**
   - `⌘K` / `/` for the palette, `Esc` closes overlays.
   - In the official table: `J`/`K` move between rows and `Enter` opens the drawer.
9. **Mobile:**
   - Tap targets are ≥ 44 px.
   - The bottom tabs stay visible, but are hidden while the on-screen keyboard is open.
   - Sheets can be dismissed by swiping down.

## 9. Internationalisation
- **react-i18next**, with `src/i18n/en.json` and `ta.json`.
- The language is stored in `localStorage['cv-lang']`. The default is `en`, or `ta` if the browser language starts with `ta` (*my call*). The setting goes on `<html lang>`.
- **Every UI string goes through `t()`;** a lint check stops new hard-coded strings in JSX.
- **Translated:** topics, departments, urgency and status labels (via key maps). Backend error `code`s map to translated messages.
- **Not translated:** AI summaries (English) and citizen descriptions (stay as written).
- **Dates and numbers:** `Intl` with `en-IN` / `ta-IN` (e.g. "3 நாட்களுக்கு முன்").
- *My call:* the translations are machine-drafted, then reviewed by a Tamil speaker on the team before the demo. Core flows (Home, Report, Mine, detail, bell, Me) must be 100 % covered.

## 10. AI preview (backend)
`POST /api/v1/triage/preview { description }` returns `{ previewId, category, department, urgency, summary, provider }`.

- **Sign-in isn't required**, because preview happens before sign-in, so it's **rate limited per IP**: 6/minute and 60/day (*my call*). It returns `429` with `Retry-After`; the UI then simply hides the preview.
- **The minimum description is 20 characters.** The result is stored in `triage_previews` with `{previewId, descriptionHash, triage, createdAt}`, and a **TTL of 15 min**.
- **The client caches** results by description hash, so editing back to the same text doesn't call the AI again.
- **`POST /complaints` accepts an optional `previewId`.** The server **reuses the stored triage** if:
  - the preview exists,
  - it isn't expired, and
  - its `descriptionHash` matches the submitted description.

  Otherwise it triages as today. **The client never supplies triage results itself**, so they can't be forged.
- **Quota effect:** at most one preview per pause, and the submit reuses it. A typical report costs **one AI call** in total, the same as today.

## 11. Backend additions (contract v1, additive only)
| Endpoint / change | Purpose |
|---|---|
| `POST /api/v1/triage/preview` | §10 |
| `POST /api/v1/complaints` + optional `previewId`, `coordinates`, `locationSource` | §7.1, §7.3 |
| `GET /api/v1/geo/reverse?lat=&lng=` | Reverse geocode via **Nominatim**. Responses are cached in Mongo (`geocode_cache`, keyed by coordinates rounded to 4 decimals, 30-day TTL). A global limit of **1 request/second** keeps us inside OSM's usage policy, and the User-Agent is a generic `CityVoice/1.0` (no personal or contact data). Signed-out users can call it, rate-limited per IP. |
| `POST /api/v1/geo/parse-maps-link { url }` | §7.3 parsing and safe redirect-following, returning `{lat, lng, areaName}` |
| `GET /api/v1/notifications?limit=` · `GET /notifications/unread-count` · `POST /notifications/{id}/read` · `POST /notifications/read-all` | §7.5. A `notifications` collection `{userId, type, ticketId, titleKey, params, readAt, createdAt}`, with a TTL of 90 days. The **outbox `NotificationHandler`** creates them, replacing today's logging stub. `titleKey` + `params` let the frontend translate the text. |
| `POST /api/v1/complaints/{id}/share` · `DELETE …/share` · `GET /api/v1/share/{token}` | §7.2. The owner can create a link and revoke it. The token is a 128-bit random URL-safe string. The public view is read-only and limited. |
| `GET /api/v1/stats/public` | Live city stats for the signed-out home: totals, resolved %, average triage time. Aggregates only; cached for 60 s. |

All of these follow the existing layers: routes → services → repositories, pydantic schemas, `{detail, code}` errors.

## 12. Frontend architecture
- **`src/components/ui/*`:** shadcn components, generated and owned in the repo (Button, Card, Dialog, Sheet, Drawer, DropdownMenu, Command, Tooltip, Badge, Skeleton, Tabs, Input, Textarea, Toast via sonner).
- **`src/app/`:** providers (Theme, I18n, Auth, Notifications), router, and the layouts `CitizenShell` and `OfficialShell`.
- **`src/features/<area>/`:** `report/`, `mine/`, `complaint/`, `notifications/`, `location/`, `admin/`, `share/`, `auth/`. Each feature holds its own components, hooks and API calls.
- **Data fetching:** keep the current `client.js` contract and extend it with the new calls. *My call:* **no new data-fetching library**. Small hooks (`useApi`, `usePolling`) follow the existing stale-response guards.
- **Kept and re-skinned:**
  - error boundaries and `lazyWithRetry`
  - the idempotency and draft hook
  - Track's polling logic, which moves into the detail view
- **Removed:** the old page CSS files, `tokens.css` (replaced by the Tailwind theme), and `chartColors.js`.
- **Lazy-loaded chunks:** the official shell and charts, the map picker, and the command palette.

## 13. Accessibility & quality bar
- Radix primitives handle focus trapping, ARIA and keyboard support for every overlay.
- Visible focus rings in both themes. A skip link. Correct `lang` on Tamil text. Form errors linked with `aria-describedby`.
- Contrast is checked for every token pair in both themes; the build includes a contrast script.
- **Test targets:**
  - The existing backend tests keep passing.
  - New backend endpoints get tests (Google Maps link parsing, preview reuse and hash mismatch, share-token visibility, notification creation).
  - Frontend: build, lint, and a manual demo checklist covering both themes and both languages, mobile and desktop.

## 14. Rollout
- Everything ships on `feature/ui-revamp`, then a PR into `develop`.
- The backend additions ship before the frontend pieces that use them, within the same branch.
- **Demo seed:** add coordinates to the 15 seeded complaints (the real Chennai locations), so maps and the public stats look alive.

## 15. Left to the builder
- The exact shadcn component variants and spacing details, within the tokens above.
- The copy text, illustrations and icons for empty states.
- How the pages are split into components.
- The chart library stays Recharts, re-themed.

## 16. Decisions log
| # | Decision | By |
|---|---|---|
| 1 | Pain points to fix: confusing navigation, plain/dated look, too many steps | User |
| 2 | Feel: Premium SaaS; optimise for the demo / judges | User |
| 3 | Navigation: citizen bottom tabs + official sidebar | User |
| 4 | Visual direction: **Indigo Night** | User |
| 5 | Report: one smart box; sign-in only at submit; balanced motion; EN + தமிழ் toggle | User |
| 6 | Citizen home: action-first; official workspace: overview dashboard | User |
| 7 | Theme: follows the device by default, with a simple sun/moon toggle | User |
| 8 | Location: GPS + map pin + text, **plus extracting coordinates from Google Maps links** | User |
| 9 | Tracking inside Mine + detail view + share link; the separate Track page is removed | User |
| 10 | In-app bell + toasts | User |
| 11 | Build stack: approach A (Tailwind v4 + shadcn/ui + Radix + Motion + react-i18next) | User |
| 12 | Font: Geist + Noto Sans Tamil, with Geist Mono for IDs and numbers | Coordinator's call (user: "choose the best") |
| 13 | Official complaints open in a side drawer (no page jump) | Coordinator's call |
| 14 | The theme follows the device live until toggled; "Use device theme" is in Me and the palette | Coordinator's call |
| 15 | AI preview after a 1.2 s pause at ≥ 20 characters, rate limited, reused on submit through a server-stored `previewId` | Coordinator's call |
| 16 | Share links use a random token with a limited public view; public coordinates rounded to about 1 km | Coordinator's call |
| 17 | Bell polls every 30 s and on focus; officials are notified only of new Critical complaints | Coordinator's call |
| 18 | Undo for status changes (6 s); confirmations only for destructive actions | Coordinator's call |
| 19 | Google Maps links are parsed server-side, with safe redirect-following limited to Google hosts | Coordinator's call |
| 20 | Nominatim is called through a backend proxy with a cache and a 1 request/second limit | Coordinator's call |
| 21 | No new data-fetching library; extend `client.js` with small hooks | Coordinator's call |
| 22 | Default language is `ta` when the browser language is Tamil, else `en`; machine-drafted, team-reviewed Tamil | Coordinator's call |
