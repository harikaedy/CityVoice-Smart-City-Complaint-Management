// Contract file — coordinator-owned. Workers consume, never edit.
const BASE = '/api'

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })

  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      // non-JSON error body — keep statusText
    }
    const err = new Error(detail || 'Request failed')
    err.status = res.status
    throw err
  }

  return res.json()
}

/** @param {{description: string, location: string, photoUrl?: string}} body */
export const createComplaint = (body) =>
  request('/complaints', { method: 'POST', body: JSON.stringify(body) })

/** @param {string} ticketId */
export const getComplaint = (ticketId) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`)

/** @param {{status?: string, urgency?: string, category?: string}} filters */
export const listComplaints = (filters = {}) => {
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => Boolean(v)),
  )
  const qs = params.toString()
  return request(`/complaints${qs ? `?${qs}` : ''}`)
}

/** @returns {Promise<{total: number, byStatus: Record<string, number>, byCategory: Record<string, number>, criticalOpen: number}>} */
export const getStats = () => request('/stats')

/** @param {string} ticketId @param {'New'|'In Progress'|'Resolved'} status */
export const updateStatus = (ticketId, status) =>
  request(`/complaints/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
