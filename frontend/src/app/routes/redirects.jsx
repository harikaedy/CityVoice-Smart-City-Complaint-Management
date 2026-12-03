import { Navigate, useSearchParams } from 'react-router-dom'
import { normalizeTicketId } from '@/lib/ticket.js'

/** Old /track?id=CV-1042 → /mine/CV-1042 (spec §6.1); no id → /mine. */
export function TrackRedirect() {
  const [searchParams] = useSearchParams()
  const raw = searchParams.get('id') || ''
  const ticketId = normalizeTicketId(raw) || raw.trim()
  return <Navigate to={ticketId ? `/mine/${encodeURIComponent(ticketId)}` : '/mine'} replace />
}
