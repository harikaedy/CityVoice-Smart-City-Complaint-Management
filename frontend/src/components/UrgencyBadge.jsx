import './Badge.css'

const URGENCY_CLASS = {
  Critical: 'cv-badge--critical',
  High: 'cv-badge--high',
  Low: 'cv-badge--low',
}

/** Colour-coded urgency pill: Critical (red) / High (amber) / Low (green). */
export function UrgencyBadge({ urgency, size = 'md' }) {
  const variant = URGENCY_CLASS[urgency] ?? 'cv-badge--neutral'
  const sizeClass = size === 'lg' ? ' cv-badge--lg' : ''
  return (
    <span className={`cv-badge ${variant}${sizeClass}`}>
      <span className="cv-badge__dot" aria-hidden="true" />
      <span>
        <span className="sr-only">Urgency: </span>
        {urgency || 'Unknown'}
      </span>
    </span>
  )
}
