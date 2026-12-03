import './Badge.css'
import './TriageBadge.css'

// Copy shared with the admin table's TriageTag (Badges.jsx) so both say the same thing.
// Plain string constants keep this file fast-refresh friendly.
export const TRIAGE_PENDING_LABEL = 'AI triage pending'
export const TRIAGE_PENDING_EXPLANATION =
  'AI was busy, so we saved your complaint and it will be categorized automatically shortly.'
export const TRIAGE_FALLBACK_LABEL = 'Auto-categorized (AI unavailable)'
export const TRIAGE_FALLBACK_EXPLANATION =
  'Our AI was unavailable, so this complaint was given a default category.'

/**
 * Triage provenance pill (F1).
 * - triage.pending              -> amber "AI triage pending"
 * - source 'fallback', settled  -> muted "Auto-categorized (AI unavailable)"
 * - missing triage / source 'ai' -> nothing
 *
 * When `explain` is true the pending explanation is shown as a visible sentence
 * under the pill; otherwise it is kept for screen readers (and as a tooltip).
 */
export function TriageBadge({ triage, size = 'md', explain = false, className = '' }) {
  const pending = Boolean(triage?.pending)
  const fallback = !pending && triage?.source === 'fallback'
  if (!pending && !fallback) return null

  const label = pending ? TRIAGE_PENDING_LABEL : TRIAGE_FALLBACK_LABEL
  const explanation = pending ? TRIAGE_PENDING_EXPLANATION : TRIAGE_FALLBACK_EXPLANATION
  const variant = pending ? 'cv-badge--triage-pending' : 'cv-badge--neutral'
  const sizeClass = size === 'lg' ? ' cv-badge--lg' : size === 'sm' ? ' cv-badge--sm' : ''
  const showSentence = explain && pending
  // The outer className goes on whichever element is outermost.
  const pillClass = `cv-badge cv-triage-badge ${variant}${sizeClass}${!showSentence && className ? ` ${className}` : ''}`

  const pill = (
    <span
      className={pillClass}
      title={showSentence ? undefined : explanation}
    >
      <span className={`cv-badge__dot${pending ? ' cv-triage-badge__pulse' : ''}`} aria-hidden="true" />
      <span>
        {label}
        {!showSentence && <span className="sr-only">. {explanation}</span>}
      </span>
    </span>
  )

  if (!showSentence) return pill

  return (
    <div className={`cv-triage-note ${className}`.trim()}>
      {pill}
      <p className="cv-triage-note__text">{explanation}</p>
    </div>
  )
}
