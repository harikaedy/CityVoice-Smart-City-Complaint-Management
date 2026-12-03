import { AlertIcon } from './Icons.jsx'
import './Field.css'

/** ids the control should reference via aria-describedby. */
export function describedBy(id, { hint, error } = {}) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined
}

/**
 * Label + control + hint/counter + inline error.
 * The control (children) must use `id` and `aria-describedby={describedBy(id, { hint, error })}`.
 */
export function Field({ id, label, required = false, optionalText, hint, error, counter, children }) {
  return (
    <div className={`cv-field${error ? ' has-error' : ''}`}>
      <label className="cv-field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="cv-field__req" aria-hidden="true">
            {' '}
            *
          </span>
        ) : (
          optionalText && <span className="cv-field__optional"> {optionalText}</span>
        )}
      </label>

      {children}

      {(hint || counter) && (
        <div className="cv-field__meta">
          {hint ? (
            <span id={`${id}-hint`} className="cv-field__hint">
              {hint}
            </span>
          ) : (
            <span />
          )}
          {counter}
        </div>
      )}

      {error && (
        <p id={`${id}-error`} className="cv-field__error">
          <AlertIcon size={16} />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}
