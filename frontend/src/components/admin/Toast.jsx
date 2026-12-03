import { AlertIcon, CloseIcon } from './Icons.jsx'
import './admin.css'

/** Error toast. Parent controls lifetime (auto-dismiss) via `onDismiss`. */
export function Toast({ message, onDismiss }) {
  if (!message) return null
  return (
    <div className="adm-toast" role="alert">
      <span className="adm-toast__icon">
        <AlertIcon />
      </span>
      <p className="adm-toast__message">{message}</p>
      <button
        type="button"
        className="adm-toast__close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <CloseIcon />
      </button>
    </div>
  )
}
