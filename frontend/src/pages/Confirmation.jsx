import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AiTriage } from '../components/AiTriage.jsx'
import { CopyButton } from '../components/CopyButton.jsx'
import { DateTime } from '../components/DateTime.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import {
  CalendarIcon,
  CheckCircleIcon,
  ImageIcon,
  MapPinIcon,
  PencilIcon,
  SearchIcon,
} from '../components/Icons.jsx'
import { ListIcon } from '../components/auth/AuthIcons.jsx'
import './Confirmation.css'

function isSafeHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export default function Confirmation() {
  const location = useLocation()
  const complaint = location.state?.complaint
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  if (!complaint || !complaint.ticketId) {
    return (
      <div className="page page--narrow">
        <div className="cv-card empty-state">
          <span className="empty-state__icon" aria-hidden="true">
            <SearchIcon size={30} />
          </span>
          <h1 ref={headingRef} tabIndex={-1}>
            Nothing to confirm here
          </h1>
          <p>
            This page shows the result right after you submit a complaint. If you already have a ticket ID, you can
            track it, or you can report a new issue.
          </p>
          <div className="page-actions">
            <Link to="/track" className="cv-btn cv-btn--primary">
              <SearchIcon size={18} />
              Track a complaint
            </Link>
            <Link to="/submit" className="cv-btn cv-btn--secondary">
              <PencilIcon size={18} />
              Report an issue
            </Link>
            <Link to="/my-complaints" className="cv-btn cv-btn--secondary">
              <ListIcon size={18} />
              View my complaints
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const { ticketId } = complaint

  return (
    <div className="page page--narrow confirmation">
      <section className="confirm-hero" aria-labelledby="confirm-title">
        <span className="confirm-hero__check" aria-hidden="true">
          <CheckCircleIcon size={34} />
        </span>
        <h1 id="confirm-title" ref={headingRef} tabIndex={-1}>
          Complaint registered
        </h1>
        <p className="confirm-hero__lead">
          {complaint.triage?.pending
            ? 'Thank you. Your complaint has been saved. It will be categorized and routed automatically shortly.'
            : complaint.triage?.source === 'fallback'
              ? 'Thank you. Your complaint has been saved and sent for handling.'
              : 'Thank you. Your complaint has been triaged by AI and sent to the responsible department.'}
        </p>

        <div className="ticket">
          <span className="ticket__label">Your ticket ID</span>
          <div className="ticket__row">
            <strong className="ticket__id">{ticketId}</strong>
            <CopyButton text={ticketId} label={`Copy ticket ID ${ticketId}`} />
          </div>
          <span className="ticket__hint">Save this ID to check the status of your complaint later.</span>
        </div>
      </section>

      <AiTriage complaint={complaint} />

      <section className="cv-card original" aria-labelledby="original-title">
        <div className="original__head">
          <h2 id="original-title">Your complaint</h2>
          <StatusBadge status={complaint.status || 'New'} />
        </div>
        <blockquote className="original__text">{complaint.description}</blockquote>
        <ul className="original__meta">
          <li>
            <MapPinIcon size={16} />
            <span>
              <span className="sr-only">Location: </span>
              {complaint.location}
            </span>
          </li>
          {complaint.createdAt && (
            <li>
              <CalendarIcon size={16} />
              <span>
                <span className="sr-only">Submitted: </span>
                <DateTime value={complaint.createdAt} />
              </span>
            </li>
          )}
          {complaint.photoUrl && isSafeHttpUrl(complaint.photoUrl) && (
            <li>
              <ImageIcon size={16} />
              <a href={complaint.photoUrl} target="_blank" rel="noopener noreferrer">
                View attached photo
              </a>
            </li>
          )}
        </ul>
      </section>

      <div className="page-actions confirmation__actions">
        <Link to={`/track?id=${encodeURIComponent(ticketId)}`} className="cv-btn cv-btn--primary cv-btn--lg">
          <SearchIcon size={20} />
          Track this complaint
        </Link>
        <Link to="/my-complaints" className="cv-btn cv-btn--secondary cv-btn--lg">
          <ListIcon size={20} />
          View my complaints
        </Link>
        <Link to="/submit" className="cv-btn cv-btn--secondary cv-btn--lg">
          <PencilIcon size={20} />
          Report another
        </Link>
      </div>
    </div>
  )
}
