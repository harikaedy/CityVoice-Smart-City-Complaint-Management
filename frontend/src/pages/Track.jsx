import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getComplaint } from '../api/client.js'
import { AiTriage } from '../components/AiTriage.jsx'
import { CopyButton } from '../components/CopyButton.jsx'
import { DateTime } from '../components/DateTime.jsx'
import { Field, describedBy } from '../components/Field.jsx'
import { Spinner } from '../components/Spinner.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import { StatusTimeline } from '../components/StatusTimeline.jsx'
import { AlertIcon, CalendarIcon, ImageIcon, MapPinIcon, PencilIcon, SearchIcon } from '../components/Icons.jsx'
import { ListIcon } from '../components/auth/AuthIcons.jsx'
import { useAuth } from '../components/auth/useAuth.js'
import './Track.css'

// While AI triage is pending, quietly refetch this often so the real category appears (F1).
const TRIAGE_POLL_MS = 15000

/** Ticket IDs look like "CV-4821": trim, drop inner spaces, upper-case. */
function normalizeTicketId(value) {
  return value.replace(/\s+/g, '').toUpperCase()
}

function isSafeHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export default function Track() {
  const { user } = useAuth()
  // Citizens can only look up their own tickets (others 404), so say so; admins see everything.
  const ownerScoped = user?.role !== 'admin'
  const [searchParams, setSearchParams] = useSearchParams()
  const idParam = normalizeTicketId(searchParams.get('id') || '')

  const [input, setInput] = useState(idParam)
  const [inputError, setInputError] = useState('')
  const [result, setResult] = useState({ status: 'idle' }) // idle | loading | success | notfound | error
  const requestRef = useRef(0)
  const inputRef = useRef(null)

  const load = useCallback(async (ticketId) => {
    const requestId = ++requestRef.current
    setResult({ status: 'loading', ticketId })
    try {
      const complaint = await getComplaint(ticketId)
      if (requestId !== requestRef.current) return
      setResult({ status: 'success', ticketId, complaint })
    } catch (err) {
      if (requestId !== requestRef.current) return
      if (err?.status === 404) {
        setResult({ status: 'notfound', ticketId })
      } else if (err?.status === 401) {
        setResult({
          status: 'error',
          ticketId,
          message: 'Your session has expired. Please sign in again to see your complaint.',
        })
      } else if (typeof err?.status !== 'number') {
        setResult({
          status: 'error',
          ticketId,
          message: 'We could not reach CityVoice. Please check your connection and try again.',
        })
      } else {
        setResult({
          status: 'error',
          ticketId,
          message: 'Something went wrong while looking up your complaint. Please try again in a moment.',
        })
      }
    }
  }, [])

  // Auto-fetch whenever ?id= is present or changes (e.g. arriving from the confirmation page).
  useEffect(() => {
    if (idParam) load(idParam)
  }, [idParam, load])

  // Quiet background refresh while triage is pending: no loading state, errors are
  // ignored (the next tick tries again). It stops as soon as the complaint is no
  // longer pending, the user looks up another ID, or the page unmounts. Each tick
  // takes a request number, so a response that lost the race to a newer request
  // (or to a user-triggered lookup) is dropped.
  const pollTicketId =
    result.status === 'success' && result.complaint?.triage?.pending ? result.ticketId : null

  useEffect(() => {
    if (!pollTicketId) return undefined
    let cancelled = false
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const requestId = ++requestRef.current
      getComplaint(pollTicketId)
        .then((complaint) => {
          if (cancelled || requestId !== requestRef.current) return
          setResult({ status: 'success', ticketId: pollTicketId, complaint })
        })
        .catch(() => {
          // Quiet refresh: keep showing what we have.
        })
    }, TRIAGE_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [pollTicketId])

  function handleSubmit(e) {
    e.preventDefault()
    const ticketId = normalizeTicketId(input)
    if (!ticketId) {
      setInputError('Please enter your ticket ID.')
      inputRef.current?.focus()
      return
    }
    setInputError('')
    setInput(ticketId)
    if (ticketId === idParam) {
      load(ticketId) // same ID: URL unchanged, so refetch directly
    } else {
      setSearchParams({ id: ticketId })
    }
  }

  const loading = result.status === 'loading'

  return (
    <div className="page track">
      <header className="page-header">
        <span className="page-eyebrow">Track a complaint</span>
        <h1>Check your complaint status</h1>
        <p>Enter the ticket ID you received when you submitted your complaint.</p>
      </header>

      <form className="cv-card track-form" onSubmit={handleSubmit} noValidate role="search">
        <Field
          id="ticketId"
          label="Ticket ID"
          hint="For example: CV-4821"
          error={inputError}
        >
          <div className="track-form__row">
            <input
              ref={inputRef}
              id="ticketId"
              name="ticketId"
              type="text"
              className="cv-input track-form__input"
              placeholder="CV-0000"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                if (inputError) setInputError('')
              }}
              aria-invalid={Boolean(inputError)}
              aria-describedby={describedBy('ticketId', { hint: true, error: inputError })}
            />
            <button type="submit" className="cv-btn cv-btn--primary track-form__btn" disabled={loading}>
              {loading ? <Spinner size={18} /> : <SearchIcon size={18} />}
              {loading ? 'Searching…' : 'Track'}
            </button>
          </div>
        </Field>
      </form>

      <div className="track-result" aria-live="polite" aria-busy={loading}>
        {result.status === 'loading' && (
          <div className="cv-card track-loading">
            <Spinner size={28} />
            <span>
              Looking up <strong className="mono">{result.ticketId}</strong>…
            </span>
          </div>
        )}

        {result.status === 'notfound' && (
          <div className="cv-card empty-state">
            <span className="empty-state__icon" aria-hidden="true">
              <SearchIcon size={30} />
            </span>
            <h2>
              No complaint found with ID <span className="mono">{result.ticketId}</span>
              {ownerScoped && ' in your account'}
            </h2>
            <p>
              {ownerScoped
                ? 'You can only track complaints you reported yourself. Check the ID, or find it in My complaints.'
                : 'Please check the ID and try again. Ticket IDs look like CV-4821.'}
            </p>
            <div className="page-actions">
              {ownerScoped && (
                <Link to="/my-complaints" className="cv-btn cv-btn--primary">
                  <ListIcon size={18} />
                  My complaints
                </Link>
              )}
              <Link to="/submit" className="cv-btn cv-btn--secondary">
                <PencilIcon size={18} />
                Report a new issue
              </Link>
            </div>
          </div>
        )}

        {result.status === 'error' && (
          <div className="cv-banner cv-banner--error" role="alert">
            <AlertIcon className="cv-banner__icon" size={20} />
            <div className="track-error">
              <strong>Could not load complaint {result.ticketId}</strong>
              <span>{result.message}</span>
              <button
                type="button"
                className="cv-btn cv-btn--secondary track-error__retry"
                onClick={() => load(result.ticketId)}
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {result.status === 'success' && <ComplaintResult complaint={result.complaint} />}
      </div>
    </div>
  )
}

function ComplaintResult({ complaint }) {
  return (
    <article className="cv-card result" aria-labelledby="result-title">
      <header className="result__head">
        <div className="result__id">
          <span className="result__label">Ticket ID</span>
          <div className="result__id-row">
            <h2 id="result-title" className="mono">
              {complaint.ticketId}
            </h2>
            <CopyButton text={complaint.ticketId} label={`Copy ticket ID ${complaint.ticketId}`} />
          </div>
        </div>
        <div className="result__status">
          <span className="result__label">Current status</span>
          <StatusBadge status={complaint.status} size="lg" />
        </div>
      </header>

      <section className="result__section" aria-labelledby="progress-title">
        <h3 id="progress-title" className="result__section-title">
          Progress
        </h3>
        <StatusTimeline complaint={complaint} />
      </section>

      <div className="result__triage">
        <AiTriage complaint={complaint} title="AI triage" headingLevel={3} compact />
        {complaint.triage?.pending && (
          <p className="result__refresh-hint">This page checks for the final category automatically.</p>
        )}
      </div>

      <section className="result__section" aria-labelledby="details-title">
        <h3 id="details-title" className="result__section-title">
          Complaint details
        </h3>
        <dl className="result__meta">
          <div>
            <dt>
              <MapPinIcon size={16} /> Location
            </dt>
            <dd>{complaint.location || '—'}</dd>
          </div>
          <div>
            <dt>
              <CalendarIcon size={16} /> Submitted
            </dt>
            <dd>
              <DateTime value={complaint.createdAt} />
            </dd>
          </div>
          {complaint.updatedAt && (
            <div>
              <dt>
                <CalendarIcon size={16} /> Last updated
              </dt>
              <dd>
                <DateTime value={complaint.updatedAt} />
              </dd>
            </div>
          )}
          {complaint.photoUrl && isSafeHttpUrl(complaint.photoUrl) && (
            <div>
              <dt>
                <ImageIcon size={16} /> Photo
              </dt>
              <dd>
                <a href={complaint.photoUrl} target="_blank" rel="noopener noreferrer">
                  View attached photo
                </a>
              </dd>
            </div>
          )}
        </dl>
        {complaint.description && <blockquote className="result__desc">{complaint.description}</blockquote>}
      </section>
    </article>
  )
}
