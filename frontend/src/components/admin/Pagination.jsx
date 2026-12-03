import './admin.css'

export function Pagination({ offset, limit, total, disabled = false, onPageChange }) {
  const from = total === 0 ? 0 : offset + 1
  const to = Math.min(offset + limit, total)
  const page = Math.floor(offset / limit) + 1
  const pageCount = Math.max(1, Math.ceil(total / limit))
  const hasPrev = offset > 0
  const hasNext = offset + limit < total

  return (
    <nav className="adm-pagination" aria-label="Complaint table pages">
      <p className="adm-pagination__summary" aria-live="polite">
        {total === 0 ? (
          'No results'
        ) : (
          <>
            Showing{' '}
            <strong>
              {from}–{to}
            </strong>{' '}
            of <strong>{total}</strong>
          </>
        )}
      </p>
      <div className="adm-pagination__controls">
        <button
          type="button"
          className="adm-btn"
          disabled={disabled || !hasPrev}
          onClick={() => onPageChange(Math.max(0, offset - limit))}
        >
          Previous
        </button>
        <span className="adm-pagination__page">
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          className="adm-btn"
          disabled={disabled || !hasNext}
          onClick={() => onPageChange(offset + limit)}
        >
          Next
        </button>
      </div>
    </nav>
  )
}
