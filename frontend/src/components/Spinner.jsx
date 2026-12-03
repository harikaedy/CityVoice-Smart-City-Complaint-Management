import './Spinner.css'

/** Decorative spinner. Pair it with visible or live-region text describing the wait. */
export function Spinner({ size = 20, className = '' }) {
  return (
    <span
      className={`cv-spinner ${className}`.trim()}
      style={{ '--cv-spinner-size': `${size}px` }}
      aria-hidden="true"
    />
  )
}
