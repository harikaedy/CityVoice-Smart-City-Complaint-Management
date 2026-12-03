import { TriageTag, UrgencyBadge } from './Badges.jsx'
import { formatDateParts } from './format.js'
import { StatusSelect } from './StatusSelect.jsx'
import './admin.css'
import './ComplaintTable.css'

const COLUMNS = [
  'Ticket ID',
  'Summary',
  'Category',
  'Department',
  'Urgency',
  'Status',
  'Location',
  'Created',
]
const SKELETON_ROWS = 6

function SkeletonRows() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <tr key={row} className="adm-table__skeleton-row" aria-hidden="true">
      {COLUMNS.map((col) => (
        <td key={col}>
          <span className="adm-skeleton" />
        </td>
      ))}
    </tr>
  ))
}

function MessageRow({ children }) {
  return (
    <tr>
      <td colSpan={COLUMNS.length} className="adm-table__message">
        {children}
      </td>
    </tr>
  )
}

function CreatedCell({ value }) {
  const parts = formatDateParts(value)
  if (!parts) return <span className="adm-table__muted">—</span>
  return (
    <time dateTime={value} title={parts.full} className="adm-table__date">
      <span>{parts.date}</span>
      <span className="adm-table__muted">{parts.time}</span>
    </time>
  )
}

export function ComplaintTable({
  items,
  status, // 'loading' | 'ready' | 'error'
  error,
  hasFilters,
  pendingIds,
  freshIds,
  onRetry,
  onClearFilters,
  onStatusChange,
}) {
  let rows
  if (status === 'loading') {
    rows = <SkeletonRows />
  } else if (status === 'error') {
    rows = (
      <MessageRow>
        <div className="adm-state adm-state--error" role="alert">
          <p className="adm-state__title">Couldn&apos;t load complaints</p>
          <p className="adm-state__text">{error || 'Something went wrong.'}</p>
          <button type="button" className="adm-btn" onClick={onRetry}>
            Try again
          </button>
        </div>
      </MessageRow>
    )
  } else if (items.length === 0) {
    rows = (
      <MessageRow>
        <div className="adm-state">
          <p className="adm-state__title">
            {hasFilters ? 'No complaints match these filters' : 'No complaints yet'}
          </p>
          <p className="adm-state__text">
            {hasFilters
              ? 'Try widening the filters to see more complaints.'
              : 'New complaints will show up here automatically.'}
          </p>
          {hasFilters ? (
            <button type="button" className="adm-btn" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      </MessageRow>
    )
  } else {
    rows = items.map((c) => {
      const isCritical = c.urgency === 'Critical'
      const isFresh = freshIds.has(c.ticketId)
      const className = [
        isCritical ? 'adm-row--critical' : '',
        isFresh ? 'adm-row--fresh' : '',
      ]
        .filter(Boolean)
        .join(' ')
      return (
        <tr key={c.ticketId} className={className || undefined}>
          <td className="adm-table__ticket">
            {c.ticketId}
            {isFresh ? <span className="adm-table__new-tag">New</span> : null}
          </td>
          <td className="adm-table__summary">
            <span title={c.description || undefined}>{c.aiSummary || c.description || '—'}</span>
          </td>
          <td>
            <div className="adm-table__category">
              <span>{c.category || '—'}</span>
              <TriageTag triage={c.triage} />
            </div>
          </td>
          <td className="adm-table__muted">{c.department || '—'}</td>
          <td>
            <UrgencyBadge urgency={c.urgency} />
          </td>
          <td>
            <StatusSelect
              ticketId={c.ticketId}
              status={c.status}
              pending={pendingIds.has(c.ticketId)}
              onChange={(next) => onStatusChange(c, next)}
            />
          </td>
          <td className="adm-table__location">{c.location || '—'}</td>
          <td>
            <CreatedCell value={c.createdAt} />
          </td>
        </tr>
      )
    })
  }

  return (
    <div
      className="adm-table-scroll"
      role="region"
      aria-label="Complaints table"
      tabIndex={0}
      aria-busy={status === 'loading' || undefined}
    >
      <table className="adm-table">
        <caption className="adm-sr-only">
          Complaints, newest first. Critical complaints are marked with a red edge.
        </caption>
        <thead>
          <tr>
            {COLUMNS.map((col) => (
              <th key={col} scope="col">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  )
}
