import { Link } from 'react-router-dom'
import { CompassIcon } from './Icons.jsx'

export function NotFound() {
  return (
    <div className="page page--narrow">
      <div className="cv-card empty-state">
        <span className="empty-state__icon" aria-hidden="true">
          <CompassIcon size={30} />
        </span>
        <h1>Page not found</h1>
        <p>The page you are looking for does not exist or may have moved.</p>
        <div className="page-actions">
          <Link to="/" className="cv-btn cv-btn--primary">
            Go to home
          </Link>
          <Link to="/track" className="cv-btn cv-btn--secondary">
            Track a complaint
          </Link>
        </div>
      </div>
    </div>
  )
}
