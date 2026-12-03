import { slugify } from './format.js'
import './admin.css'

const KNOWN_URGENCIES = new Set(['critical', 'high', 'low'])
const KNOWN_STATUSES = new Set(['new', 'in-progress', 'resolved'])

export function UrgencyBadge({ urgency }) {
  const slug = slugify(urgency)
  const tone = KNOWN_URGENCIES.has(slug) ? slug : 'neutral'
  return <span className={`adm-badge adm-badge--${tone}`}>{urgency || 'Unknown'}</span>
}

export function StatusDot({ status }) {
  const slug = slugify(status)
  const tone = KNOWN_STATUSES.has(slug) ? slug : 'neutral'
  return <span className={`adm-dot adm-dot--${tone}`} aria-hidden="true" />
}
