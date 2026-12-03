# Complaint photos (Cloudinary) and status-change email

**Branch:** `feature/photos-and-status-email` (from `feature/ui-revamp`) · **Date:** 2026-12-03
**Status:** approved in conversation (recipients: the citizen who filed + every admin as a team copy; sender: Resend).

## 1. Photos

### 1.1 Flow
1. The citizen picks a photo in the Report box. If they're signed in, it uploads at once, with a progress bar. If they're signed out, it uploads as the first step of submitting, right after sign-in.
2. `POST /api/v1/media/complaint-photo` (multipart, field `file`) returns `{publicId, url, width, height}`. The image is stored on Cloudinary under `cityvoice/<ownerId>/`.
3. Submitting the complaint sends `photoPublicId`. The server attaches the image only if this user uploaded it and it hasn't been attached yet.

### 1.2 Validation and privacy (server, in order)
- Reject by size **before** reading the whole body: 5 MB max (`413 PHOTO_TOO_LARGE`).
- Check the **magic bytes**, not the file name or client MIME type: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`. Anything else → `415 PHOTO_UNSUPPORTED_TYPE`.
- Open with Pillow and verify. Failure → `422 PHOTO_INVALID`.
- **Re-encode** to JPEG (quality 85), which strips every metadata block including GPS EXIF. Cap the longest side at 2048 px.
- Upload the re-encoded bytes with a **server-side signed** upload (`cloudinary` SDK, API secret never leaves the server).
- Rate limit per user: `RATE_LIMIT_UPLOAD_PER_DAY` (default 30). Over → `429 RATE_LIMITED`.
- Missing Cloudinary settings → `503 MEDIA_NOT_CONFIGURED`.

### 1.3 Storage
- Collection `media_uploads`: `{_id: publicId, ownerId, url, width, height, bytes, createdAt, usedBy: null | ticketId}`. A TTL of 7 days applies to unused uploads only (`usedBy` is null).
- Attaching: a single compare-and-set `update_one({_id: publicId, ownerId, usedBy: null}, {$set: {usedBy: ticketId}})` **inside the complaint's transaction**. Zero matches → `422 PHOTO_NOT_FOUND`.

### 1.4 Complaint shape
- `photo: {url, publicId, width, height} | null` on the Complaint, returned to the owner and to admins.
- **Never** on the public share view (`/share/{token}`), and never in logs.

## 2. Status-change email

### 2.1 Triggers and recipients
Sent from the outbox for every `complaint.status_changed` event, through a new `EmailHandler`:
- **Citizen**: the complaint's `ownerEmail`, if present (seeded complaints have none and are skipped).
- **Team copy**: every address in `ADMIN_EMAILS`, deduplicated, including the admin who made the change.

Each send is recorded in `email_deliveries` `{_id: "<eventId>:<recipient>", sentAt}`. A redelivered event skips recipients that already have a record. A send failure raises, so the relay retries with backoff.

### 2.2 Event payload (additive)
`complaint.status_changed` gains: `ownerEmail`, `ownerName`, `category`, `aiSummary`, `description` (first 280 characters), `location`, `photoUrl` (Cloudinary URL or null), `actorEmail`.

### 2.3 Subjects (dynamic)
Let `T` be the ticket, `C` the category, `U` the urgency, `F`→`X` the old and new status labels.

**Citizen** (by transition):
| Transition | Subject | Headline |
|---|---|---|
| New → In Progress | `{T} · {C}: work has started` | Work has started on your complaint |
| → Resolved | `{T} · {C}: resolved` | Your complaint has been resolved |
| Resolved → In Progress | `{T} · {C}: reopened` | Your complaint has been reopened |
| any other | `{T} · {C}: now {X}` | Your complaint has been updated |

**Team copy** (all admins):
`[{U}] {T} {F} → {X} · {C}`, for example `[Critical] CV-1042 New → In Progress · Drainage & Sewage`.

Subjects are single-line: strip CR and LF, and cut the subject at 150 characters.

### 2.4 Body
Both messages have an HTML version and a plain-text version.
- **Citizen**: greeting ("Hello {ownerName}," or "Hello,"), headline, ticket, category, department, location, status line (`{F} → {X}`, time in IST), a button to `{APP_PUBLIC_URL}/mine/{T}`, and the photo thumbnail when there is one. Footer: "You're receiving this because you reported this issue on CityVoice."
- **Team copy**: a details table (ticket, urgency, category, department, status change, changed by, time), the description excerpt, the AI summary, the location, a button to `{APP_PUBLIC_URL}/admin/complaints?open={T}`, and the photo thumbnail.

### 2.5 Safety
- Every dynamic value is HTML-escaped. Complaint text is untrusted input.
- Links are built only from `APP_PUBLIC_URL`, which must be `http://` or `https://`.
- Thumbnails use a Cloudinary transformation (`w_480,c_limit`).

### 2.6 Providers
- `EMAIL_PROVIDER=resend` (the sender): `POST https://api.resend.com/emails` with `Authorization: Bearer RESEND_API_KEY`. `EMAIL_FROM` defaults to `CityVoice <onboarding@resend.dev>`. Startup refuses `resend` without a key.
- `EMAIL_PROVIDER=log` (default): logs the subject and a masked recipient, and never the body.
- Logs never contain emails in full, descriptions or tokens.

## 3. Settings (new, all in `.env.example`)
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` (default `cityvoice`), `UPLOAD_MAX_BYTES` (5242880), `RATE_LIMIT_UPLOAD_PER_DAY` (30), `EMAIL_PROVIDER` (`log`), `RESEND_API_KEY`, `EMAIL_FROM`, `APP_PUBLIC_URL` (`http://localhost:5173`).

## 4. Lanes
- **backend-media-email**: everything in `backend/`, plus `docs/backend-architecture.md`.
- **frontend-photos**: `frontend/src/features/{report,complaint,admin}/**`, `frontend/src/i18n/locales/{en,ta}/{citizen,official}.json`. The client contract in `frontend/src/api/client.js` is already set and must not change.
