// Contract file — coordinator-owned. Workers consume, never edit.
// Backend API is versioned; Vite proxies /api -> http://localhost:8000.
const BASE = '/api/v1'

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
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
    err.status = res.status
    err.code = code
    throw err
  }

  return res.json()
}

/**
 * Complaint shape:
 * { ticketId, description, location, photoUrl, category, department, urgency,
 *   aiSummary, status, statusHistory: [{status, at}], createdAt, updatedAt }
 */

/** @param {{description: string, location: string, photoUrl?: string}} body */
export const createComplaint = (body) =>
  request('/complaints', { method: 'POST', body: JSON.stringify(body) })

/** @param {string} ticketId */
export const getComplaint = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`)

/**
 * @param {{status?: string, urgency?: string, category?: string, limit?: number, offset?: number}} filters
 * @returns {Promise<{items: object[], total: number, limit: number, offset: number}>}
 */
export const listComplaints = (filters = {}) => {
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  )
  const qs = params.toString()
  return request(`/complaints${qs ? `?${qs}` : ''}`)
}

/** @returns {Promise<{total: number, byStatus: Record<string, number>, byCategory: Record<string, number>, criticalOpen: number}>} */
export const getStats = () => request('/stats')

/**
 * Throws err.status 409 / err.code 'INVALID_STATUS_TRANSITION' when the move
 * is not allowed (see STATUS_TRANSITIONS in constants.js).
 * @param {string} ticketId @param {'New'|'In Progress'|'Resolved'} status
 */
export const updateStatus = (ticketId, status) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
