import { useId } from 'react'
import { STATUS_TRANSITIONS } from '../../api/constants.js'
import { slugify } from './format.js'
import './ComplaintTable.css'

/**
 * Inline status control. Offers the current status plus ONLY the moves the
 * backend allows from it (STATUS_TRANSITIONS), so disallowed changes can't be
 * picked in the first place.
 */
export function StatusSelect({ ticketId, status, pending = false, onChange }) {
  const id = useId()
  const next = STATUS_TRANSITIONS[status] ?? []
  const options = [status, ...next.filter((s) => s !== status)]
  const locked = next.length === 0

  return (
    <div className={`adm-status adm-status--${slugify(status)}${pending ? ' is-pending' : ''}`}>
      <label htmlFor={id} className="adm-sr-only">
        Status for complaint {ticketId}
      </label>
      <select
        id={id}
        className="adm-status__select"
        value={status}
        disabled={pending || locked}
        aria-busy={pending || undefined}
        onChange={(e) => {
          if (e.target.value !== status) onChange(e.target.value)
        }}
      >
        {options.map((s) => (
          <option key={s} value={s}>
            {s === status ? s : s === 'In Progress' && status === 'Resolved' ? 'Reopen (In Progress)' : `Mark ${s}`}
          </option>
        ))}
      </select>
      {pending ? <span className="adm-sr-only">Saving…</span> : null}
    </div>
  )
}
