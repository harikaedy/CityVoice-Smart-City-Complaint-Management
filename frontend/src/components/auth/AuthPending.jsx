import { Spinner } from '../Spinner.jsx'

/** Shown by the route guards while the session check is still in flight. */
export function AuthPending({ label = 'Checking your sign-in…' }) {
  return (
    <div className="page-loading" role="status">
      <Spinner size={28} />
      <span>{label}</span>
    </div>
  )
}
