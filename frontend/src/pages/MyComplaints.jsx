import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { listMyComplaints } from '../api/client.js'
import { PAGE_SIZE } from '../api/constants.js'
import { DateTime } from '../components/DateTime.jsx'
import { Spinner } from '../components/Spinner.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import { TriageBadge } from '../components/TriageBadge.jsx'
import { UrgencyBadge } from '../components/UrgencyBadge.jsx'
import { AlertIcon, CalendarIcon, PencilIcon, TagIcon } from '../components/Icons.jsx'
import { InboxIcon } from '../components/auth/AuthIcons.jsx'
import './MyComplaints.css'

export default function MyComplaints() {
  const [offset, setOffset] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({ status: 'loading', page: null, message: '' }) // loading | success | error
  const listTopRef = useRef(null)

  // State is only written once the request settles; the handlers below set the
  // "loading" state themselves, so the effect never sets state synchronously.
  useEffect(() => {
    let cancelled = false
    listMyComplaints({ limit: PAGE_SIZE, offset })
      .then((page) => {
        if (cancelled) return
        // A page past the end (e.g. the list shrank): step back to the last real page.
        if (page.items.length === 0 && page.total > 0 && offset > 0) {
          setOffset(Math.max(0, Math.floor((page.total - 1) / PAGE_SIZE) * PAGE_SIZE))
          return
        }
        setState({ status: 'success', page, message: '' })
      })
      .catch((err) => {
        if (cancelled) return
        const message =
          typeof err?.status !== 'number'
            ? 'We could not reach CityVoice. Please check your connection and try again.'
            : err.status === 401
              ? 'Your session has expired. Please sign in again.'
              : 'Something went wrong while loading your complaints. Please try again in a moment.'
        setState((prev) => ({ ...prev, status: 'error', message }))
      })
    return () => {
      cancelled = true
    }
  }, [offset, reloadKey])

  function showLoading() {
    setState((prev) => ({ ...prev, status: 'loading', message: '' }))
  }

  function goTo(nextOffset) {
    showLoading()
    setOffset(nextOffset)
    listTopRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  function retry() {
    showLoading()
    setReloadKey((n) => n + 1)
  }

  const { status, page, message } = state
  const loading = status === 'loading'
  const firstLoad = loading && !page

  return (
    <div className="page my-complaints">
      <header className="page-header mc-header" ref={listTopRef}>
        <div>
          <span className="page-eyebrow">My complaints</span>
          <h1>Your complaints</h1>
          <p>Every issue you have reported, newest first. Select one to see its full progress.</p>
        </div>
        <Link to="/submit" className="cv-btn cv-btn--primary mc-header__cta">
          <PencilIcon size={18} />
          Report an issue
        </Link>
      </header>

      <div aria-live="polite" aria-busy={loading}>
        {firstLoad && (
          <div className="cv-card mc-loading" role="status">
            <Spinner size={28} />
            <span>Loading your complaints…</span>
          </div>
        )}

        {status === 'error' && (
          <div className="cv-banner cv-banner--error mc-banner" role="alert">
            <AlertIcon className="cv-banner__icon" size={20} />
            <div className="mc-error">
              <strong>Could not load your complaints</strong>
              <span>{message}</span>
              <button type="button" className="cv-btn cv-btn--secondary mc-error__retry" onClick={retry}>
                Try again
              </button>
            </div>
          </div>
        )}

        {page && page.total === 0 && status !== 'error' && (
          <div className="cv-card empty-state">
            <span className="empty-state__icon" aria-hidden="true">
              <InboxIcon size={30} />
            </span>
            <h2>No complaints yet</h2>
            <p>When you report an issue, it will show up here so you can follow it from New to Resolved.</p>
            <div className="page-actions">
              <Link to="/submit" className="cv-btn cv-btn--primary">
                <PencilIcon size={18} />
                Report your first issue
              </Link>
            </div>
          </div>
        )}

        {page && page.total > 0 && (
          <>
            <ul className={`mc-list${loading ? ' is-busy' : ''}`} aria-label="Your complaints">
              {page.items.map((complaint) => (
                <ComplaintItem key={complaint.ticketId} complaint={complaint} />
              ))}
            </ul>
            <Pager offset={page.offset ?? offset} total={page.total} loading={loading} onPageChange={goTo} />
          </>
        )}
      </div>
    </div>
  )
}

function ComplaintItem({ complaint }) {
  const summary = complaint.aiSummary || complaint.description || 'No summary available.'
  return (
    <li className="cv-card mc-item">
      <div className="mc-item__head">
        <h2 className="mc-item__id">
          <Link
            to={`/track?id=${encodeURIComponent(complaint.ticketId)}`}
            className="mc-item__link"
            aria-label={`${complaint.ticketId}: view complaint details`}
          >
            {complaint.ticketId}
          </Link>
        </h2>
        <StatusBadge status={complaint.status} />
      </div>
      <p className="mc-item__summary">{summary}</p>
      <ul className="mc-item__meta">
        <li className="mc-item__category">
          <TagIcon size={16} />
          <span>
            <span className="sr-only">Category: </span>
            {complaint.category || 'Uncategorised'}
          </span>
          <TriageBadge triage={complaint.triage} size="sm" />
        </li>
        <li>
          <UrgencyBadge urgency={complaint.urgency} />
        </li>
        <li>
          <CalendarIcon size={16} />
          <span>
            <span className="sr-only">Submitted: </span>
            <DateTime value={complaint.createdAt} format="date" />
          </span>
        </li>
      </ul>
    </li>
  )
}

function Pager({ offset, total, loading, onPageChange }) {
  const from = offset + 1
  const to = Math.min(offset + PAGE_SIZE, total)
  const hasPrev = offset > 0
  const hasNext = offset + PAGE_SIZE < total

  return (
    <nav className="mc-pager" aria-label="Complaint list pages">
      <p className="mc-pager__summary">
        {loading && <Spinner size={16} />}
        <span>
          Showing{' '}
          <strong>
            {from}–{to}
          </strong>{' '}
          of <strong>{total}</strong>
        </span>
      </p>
      {(hasPrev || hasNext) && (
        <div className="mc-pager__controls">
          <button
            type="button"
            className="cv-btn cv-btn--secondary"
            disabled={loading || !hasPrev}
            onClick={() => onPageChange(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <button
            type="button"
            className="cv-btn cv-btn--secondary"
            disabled={loading || !hasNext}
            onClick={() => onPageChange(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      )}
    </nav>
  )
}
