import './Badge.css'

const STATUS_CLASS = {
  New: 'cv-badge--status-new',
  'In Progress': 'cv-badge--status-progress',
  Resolved: 'cv-badge--status-resolved',
}

/** Colour-coded complaint status pill: New / In Progress / Resolved. */
export function StatusBadge({ status, size = 'md' }) {
  const variant = STATUS_CLASS[status] ?? 'cv-badge--neutral'
  const sizeClass = size === 'lg' ? ' cv-badge--lg' : ''
  return (
    <span className={`cv-badge ${variant}${sizeClass}`}>
      <span className="cv-badge__dot" aria-hidden="true" />
      <span>
        <span className="sr-only">Status: </span>
        {status || 'Unknown'}
      </span>
    </span>
  )
}
