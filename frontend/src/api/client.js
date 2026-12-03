// Contract file — coordinator-owned. Workers consume, never edit.
// Backend API is versioned; Vite proxies /api -> the FastAPI backend, so the
// httpOnly session cookie (and the cv_did device cookie) are same-origin.
const BASE = '/api/v1'

async function request(path, options = {}) {
  const { headers, ...rest } = options
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...headers },
    ...rest,
  })

  if (!res.ok) {
    let detail = res.statusText
    let code = 'HTTP_ERROR'
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
      if (typeof body.code === 'string') code = body.code
    } catch {
      // non-JSON error body — keep statusText
    }
    const err = new Error(detail || 'Request failed')
    err.status = res.status // 401 not signed in · 403 not allowed · 429 rate limited
    err.code = code
    const retryAfter = res.headers.get('Retry-After')
    if (retryAfter) err.retryAfter = Number(retryAfter)
    throw err
  }

  if (res.status === 204) return null
  return res.json()
}

/**
 * Complaint shape:
 * { ticketId, description, location, photoUrl, category, department, urgency,
 *   photo: { url, publicId, width, height } | null,   // uploaded image (Cloudinary); null if none
 *   aiSummary, status, statusHistory: [{status, at}], createdAt, updatedAt,
 *   coordinates: {lat, lng} | null,
 *   locationSource: 'gps' | 'map' | 'maps_link' | 'text' | null,
 *   triage: { source: 'ai' | 'fallback', provider: string | null, pending: boolean,
 *             attempts: number, updatedAt, latencyMs: number | null } }
 *
 * triage.provider -> which AI answered ('groq', 'gemini', 'mistral', ...); null for fallback.
 * triage.pending  -> AI was unavailable; re-triaged automatically later.
 *
 * User shape: { id, email, name, picture, role: 'citizen' | 'admin' }
 * Page shape: { items, total, limit, offset }
 */

// ---------- Auth ----------

/** @returns {Promise<{googleClientId: string | null, devLoginEnabled: boolean}>} */
export const getAuthConfig = () => request('/auth/config')

/** Exchange a Google Identity Services ID token for a session cookie. @param {string} credential */
export const signInWithGoogle = (credential) =>
  request('/auth/google', { method: 'POST', body: JSON.stringify({ credential }) })

/** Only works when the backend has AUTH_DEV_LOGIN=true (demo fallback). */
export const devLogin = (email, name) =>
  request('/auth/dev-login', { method: 'POST', body: JSON.stringify({ email, name }) })

/** @returns {Promise<object>} the User; throws err.status 401 when signed out */
export const getMe = () => request('/auth/me')

export const logout = () => request('/auth/logout', { method: 'POST' })

// ---------- AI preview (no sign-in needed; rate limited per device) ----------

/**
 * Preview the AI triage before submitting. Needs >= 20 characters.
 * Throws err.status 429 (err.retryAfter seconds) when rate limited — just hide the preview.
 * @param {string} description
 * @returns {Promise<{previewId: string, category: string, department: string,
 *   urgency: 'Critical'|'High'|'Low', summary: string, provider: string | null,
 *   source: 'ai' | 'fallback'}>}
 */
export const previewTriage = (description) =>
  request('/triage/preview', { method: 'POST', body: JSON.stringify({ description }) })

// ---------- Location (no sign-in needed; rate limited per device) ----------

/**
 * areaName/displayName are always strings (fall back to "lat, lng" when there is no address).
 * Throws err.status 503 / err.code 'GEOCODING_UNAVAILABLE' when the geocoder is down —
 * keep the coordinates and let the user type the place name.
 * @returns {Promise<{lat: number, lng: number, areaName: string, displayName: string}>}
 */
export const reverseGeocode = (lat, lng) => request(`/geo/reverse${toQuery({ lat, lng })}`)

/**
 * Find places by name (India, Tamil Nadu first). Search on submit only — Nominatim's
 * usage policy forbids search-as-you-type. q: 3–200 chars. Empty `items` = no match.
 * Errors: 429 RATE_LIMITED, 503 GEOCODING_UNAVAILABLE.
 * @param {string} q @param {{lang?: 'en'|'ta'}} [opts]
 * @returns {Promise<{items: Array<{lat: number, lng: number, areaName: string,
 *   displayName: string, outsideTamilNadu: boolean}>}>}
 */
export const searchPlaces = (q, { lang = 'en' } = {}) => request(`/geo/search${toQuery({ q, lang })}`)

/**
 * Extract coordinates from a Google Maps link (full URLs and maps.app.goo.gl / goo.gl/maps
 * short links). Throws err.code 'INVALID_MAPS_LINK' (422) when no coordinates can be found.
 * @returns {Promise<{lat: number, lng: number, areaName: string, displayName: string,
 *   outsideTamilNadu: boolean}>}
 */
export const parseMapsLink = (url) =>
  request('/geo/parse-maps-link', { method: 'POST', body: JSON.stringify({ url }) })

// ---------- Complaints (citizen) ----------

/**
 * Upload a complaint photo straight to storage (through our API, which validates,
 * strips metadata such as GPS EXIF, and stores it on Cloudinary). Requires sign-in.
 * Accepts JPEG, PNG or WebP up to 5 MB. Uses XMLHttpRequest so `onProgress` can
 * report upload progress (fetch cannot).
 * Errors (err.status / err.code): 401 NOT_AUTHENTICATED · 413 PHOTO_TOO_LARGE ·
 * 415 PHOTO_UNSUPPORTED_TYPE · 422 PHOTO_INVALID · 429 RATE_LIMITED (err.retryAfter) ·
 * 503 MEDIA_NOT_CONFIGURED.
 * @param {File} file
 * @param {{onProgress?: (fraction: number) => void, signal?: AbortSignal}} [opts]
 * @returns {Promise<{publicId: string, url: string, width: number, height: number}>}
 */
export function uploadComplaintPhoto(file, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${BASE}/media/complaint-photo`)
    xhr.withCredentials = true // same-origin session cookie
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response)
      const body = xhr.response ?? {}
      const err = new Error(typeof body.detail === 'string' ? body.detail : 'Photo upload failed')
      err.status = xhr.status
      err.code = typeof body.code === 'string' ? body.code : 'HTTP_ERROR'
      const retryAfter = Number(xhr.getResponseHeader('Retry-After'))
      if (retryAfter) err.retryAfter = retryAfter
      reject(err)
    }
    xhr.onerror = () => {
      const err = new Error('Network error during photo upload')
      err.status = 0
      err.code = 'NETWORK_ERROR'
      reject(err)
    }
    xhr.onabort = () => {
      const err = new Error('Photo upload cancelled')
      err.status = 0
      err.code = 'ABORTED'
      reject(err)
    }
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

/**
 * Requires sign-in. Pass the SAME idempotencyKey when retrying the same submission.
 * Reusing a key with a different body -> 409 IDEMPOTENCY_KEY_REUSED.
 * `previewId` lets the server reuse a stored AI preview (only if the description matches).
 * `photoPublicId` attaches a photo uploaded by this user via uploadComplaintPhoto;
 * each upload can be attached once (422 PHOTO_NOT_FOUND otherwise).
 * @param {{description: string, location: string, photoUrl?: string, photoPublicId?: string,
 *   previewId?: string, coordinates?: {lat: number, lng: number},
 *   locationSource?: 'gps'|'map'|'maps_link'|'text'}} body
 * @param {{idempotencyKey?: string}} [opts]
 */
export const createComplaint = (body, { idempotencyKey } = {}) =>
  request('/complaints', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
  })

/** Owner or admin only; anyone else gets 404. @param {string} ticketId */
export const getComplaint = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`)

/**
 * The signed-in user's own complaints, newest first.
 * status: 'New' | 'In Progress' | 'Resolved' | 'Open' ('Open' = New + In Progress).
 * @param {{status?: string, limit?: number, offset?: number}} [opts]
 */
export const listMyComplaints = ({ status, limit, offset } = {}) =>
  request(`/me/complaints${toQuery({ status, limit, offset })}`)

/**
 * PUBLIC complaints list (no sign-in). Safe fields only: no description, AI summary,
 * photo, or owner. Locations are approximate (about 1 km).
 *
 * Filters (all optional):
 *   status:     'New' | 'In Progress' | 'Resolved'
 *   urgency:    'Critical' | 'High' | 'Low'
 *   category:   one of the CATEGORIES in constants.js
 *   department: a department name (exact)
 *   area:       text, matches the area name (case-insensitive, max 100 chars)
 *   q:          ticket id prefix (e.g. "CV-10") or area text, max 100 chars
 *   from, to:   filed date range, YYYY-MM-DD (inclusive)
 *   lat, lng, radiusKm: "near me" — radiusKm is 1, 2, 5 or 10. Only complaints with an
 *               approximate location inside the radius are returned.
 *   sort:       'newest' (default) | 'oldest' | 'urgency' | 'status' | 'distance'
 *               ('distance' needs lat and lng; complaints without a location go last)
 *   limit (1–50, default 20), offset
 *
 * Errors: 422 INVALID_FILTER (bad value, or sort=distance without lat/lng), 429 RATE_LIMITED.
 * @returns {Promise<{items: Array<{ticketId: string, category: string, department: string,
 *   urgency: 'Critical'|'High'|'Low', status: string, areaName: string | null,
 *   createdAt: string, approxLocation: {lat: number, lng: number} | null,
 *   distanceKm: number | null}>, total: number, limit: number, offset: number}>}
 */
export const listPublicComplaints = (filters = {}) => request(`/public/complaints${toQuery(filters)}`)

// ---------- Share links ----------

/** Owner only (others get 404). Creates, or returns the existing active, share link (200 either way). Public URL: `${origin}/s/${token}`. @returns {Promise<{token: string, createdAt: string}>} */
export const createShareLink = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}/share`, { method: 'POST' })

/** Owner only. Revokes the share link (old URL stops working). */
export const revokeShareLink = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}/share`, { method: 'DELETE' })

/**
 * Public, no sign-in. 404 when the token is unknown or revoked.
 * @returns {Promise<{ticketId, category, department, urgency, status,
 *   statusHistory: [{status, at}], areaName: string | null, createdAt}>}
 *   — never description, summary, owner, photo or coordinates.
 */
export const getSharedComplaint = (token) => request(`/share/${encodeURIComponent(token)}`)

// ---------- Notifications (signed in) ----------

/**
 * type: 'status_changed' | 'retriaged' | 'new_critical'
 * titleKey: 'notif.statusChanged' {ticketId, status} | 'notif.retriaged' {ticketId, category}
 *           | 'notif.newCritical' {ticketId, category}   (params values are strings)
 * @returns {Promise<{items: Array<{id: string, type: string, ticketId: string | null,
 *   titleKey: string, params: Record<string, string>, readAt: string | null,
 *   createdAt: string}>}>}  unread first, then newest
 */
export const listNotifications = ({ limit = 20 } = {}) =>
  request(`/notifications${toQuery({ limit })}`)

/** @returns {Promise<{count: number}>} */
export const getUnreadCount = () => request('/notifications/unread-count')

export const markNotificationRead = (id) =>
  request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })

export const markAllNotificationsRead = () =>
  request('/notifications/read-all', { method: 'POST' })

// ---------- Public stats (no sign-in) ----------

/** @returns {Promise<{total: number, resolvedPercent: number, avgTriageSeconds: number | null}>} */
export const getPublicStats = () => request('/stats/public')

// ---------- Admin ----------

/**
 * Admin only (403 for citizens).
 * `q` matches ticket ID (exact/prefix) or AI summary / location text.
 * @param {{status?: string, urgency?: string, category?: string, q?: string,
 *   sort?: 'newest'|'oldest'|'urgency', limit?: number, offset?: number}} filters
 */
export const listComplaints = (filters = {}) => request(`/complaints${toQuery(filters)}`)

/** Admin only. @returns {Promise<{total: number, byStatus: Record<string, number>, byCategory: Record<string, number>, criticalOpen: number}>} */
export const getStats = () => request('/stats')

/**
 * Admin only. Throws err.status 409 / err.code 'INVALID_STATUS_TRANSITION' when
 * the move is not allowed (see STATUS_TRANSITIONS in constants.js).
 * Pass { keepalive: true } when flushing a delayed-commit change on `pagehide`.
 * @param {string} ticketId @param {'New'|'In Progress'|'Resolved'} status
 * @param {{keepalive?: boolean}} [opts]
 */
export const updateStatus = (ticketId, status, { keepalive = false } = {}) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
    keepalive,
  })

function toQuery(params) {
  const qs = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString()
  return qs ? `?${qs}` : ''
}
