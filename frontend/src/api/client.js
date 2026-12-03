// Contract file — coordinator-owned. Workers consume, never edit.
// Backend API is versioned; Vite proxies /api -> http://localhost:8000, so the
// httpOnly session cookie is same-origin and sent automatically.
const BASE = '/api/v1'

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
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
    err.status = res.status // 401 = not signed in, 403 = not allowed (e.g. not admin)
    err.code = code
    throw err
  }

  if (res.status === 204) return null
  return res.json()
}

/**
 * Complaint shape:
 * { ticketId, description, location, photoUrl, category, department, urgency,
 *   aiSummary, status, statusHistory: [{status, at}], createdAt, updatedAt,
 *   triage: { source: 'ai' | 'fallback', provider: string | null, pending: boolean,
 *             attempts: number, updatedAt } }
 *
 * triage.provider -> which AI answered ('groq', 'gemini', 'mistral', ...); null
 *                    for fallback results and complaints created before it existed.
 * triage.pending === true  -> AI was unavailable; the complaint is saved with a
 *                             fallback category and will be re-triaged automatically.
 * triage.source === 'fallback' && !pending -> AI gave up; category is the fallback.
 *
 * User shape:
 * { id, email, name, picture, role: 'citizen' | 'admin' }
 *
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

// ---------- Complaints (citizen) ----------

/**
 * Requires sign-in.
 * Pass the SAME idempotencyKey when retrying the same submission (e.g. after a
 * network error): the server then returns the original complaint instead of
 * creating a duplicate. Reusing a key with a different body -> 409
 * IDEMPOTENCY_KEY_REUSED.
 * @param {{description: string, location: string, photoUrl?: string}} body
 * @param {{idempotencyKey?: string}} [opts]
 */
export const createComplaint = (body, { idempotencyKey } = {}) =>
  request('/complaints', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: {
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
  })

/** Owner or admin only; anyone else gets 404. @param {string} ticketId */
export const getComplaint = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`)

/** The signed-in user's own complaints, newest first. */
export const listMyComplaints = ({ limit, offset } = {}) =>
  request(`/me/complaints${toQuery({ limit, offset })}`)

// ---------- Admin ----------

/**
 * Admin only (403 for citizens).
 * @param {{status?: string, urgency?: string, category?: string, limit?: number, offset?: number}} filters
 */
export const listComplaints = (filters = {}) => request(`/complaints${toQuery(filters)}`)

/** Admin only. @returns {Promise<{total: number, byStatus: Record<string, number>, byCategory: Record<string, number>, criticalOpen: number}>} */
export const getStats = () => request('/stats')

/**
 * Admin only. Throws err.status 409 / err.code 'INVALID_STATUS_TRANSITION' when
 * the move is not allowed (see STATUS_TRANSITIONS in constants.js).
 * @param {string} ticketId @param {'New'|'In Progress'|'Resolved'} status
 */
export const updateStatus = (ticketId, status) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })

function toQuery(params) {
  const qs = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString()
  return qs ? `?${qs}` : ''
}
