import {
  TRIAGE_FALLBACK_EXPLANATION,
  TRIAGE_FALLBACK_LABEL,
  TRIAGE_PENDING_EXPLANATION,
  TRIAGE_PENDING_LABEL,
} from '../TriageBadge.jsx'
import { slugify } from './format.js'
import './admin.css'

const KNOWN_URGENCIES = new Set(['critical', 'high', 'low'])
const KNOWN_STATUSES = new Set(['new', 'in-progress', 'resolved'])

export function UrgencyBadge({ urgency }) {
  const slug = slugify(urgency)
  const tone = KNOWN_URGENCIES.has(slug) ? slug : 'neutral'
  return <span className={`adm-badge adm-badge--${tone}`}>{urgency || 'Unknown'}</span>
}

/**
 * Triage provenance tag for the table (F1), in the admin badge style.
 * Pending -> amber "AI triage pending"; settled fallback -> muted
 * "Auto-categorized (AI unavailable)"; AI result or no triage -> nothing.
 */
export function TriageTag({ triage }) {
  const pending = Boolean(triage?.pending)
  const fallback = !pending && triage?.source === 'fallback'
  if (!pending && !fallback) return null
  const explanation = pending ? TRIAGE_PENDING_EXPLANATION : TRIAGE_FALLBACK_EXPLANATION
  return (
    <span className={`adm-badge adm-badge--${pending ? 'high' : 'neutral'}`} title={explanation}>
      {pending ? TRIAGE_PENDING_LABEL : TRIAGE_FALLBACK_LABEL}
      <span className="adm-sr-only">. {explanation}</span>
    </span>
  )
}

export function StatusDot({ status }) {
  const slug = slugify(status)
  const tone = KNOWN_STATUSES.has(slug) ? slug : 'neutral'
  return <span className={`adm-dot adm-dot--${tone}`} aria-hidden="true" />
}
