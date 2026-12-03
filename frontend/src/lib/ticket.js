/** Ticket IDs look like CV-1042. People type "cv1042", " cv-1042 " or "1042". */
const TICKET_RE = /^\s*(?:cv\s*-?\s*)?(\d{3,8})\s*$/i

/** "cv 1042" → "CV-1042"; anything that isn't a ticket ID → null. */
export function normalizeTicketId(input) {
  if (typeof input !== 'string') return null
  const match = TICKET_RE.exec(input)
  return match ? `CV-${match[1]}` : null
}

/** Where a ticket opens: the drawer for admins, the detail view for citizens. */
export function ticketPath(ticketId, user) {
  const id = encodeURIComponent(ticketId)
  return user?.role === 'admin' ? `/admin/complaints?open=${id}` : `/mine/${id}`
}
