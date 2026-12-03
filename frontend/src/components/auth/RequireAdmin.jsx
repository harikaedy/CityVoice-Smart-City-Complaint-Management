import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { AuthPending } from './AuthPending.jsx'
import { ShieldIcon } from './AuthIcons.jsx'
import { loginPathFor } from './redirect.js'
import { useAuth } from './useAuth.js'
import './auth.css'

/**
 * Admin-only content. A signed-in citizen sees an explanation instead of a
 * redirect, so there is no bounce loop between /admin and /login.
 */
export function RequireAdmin({ children }) {
  const { user, status } = useAuth()
  const { pathname, search } = useLocation()

  if (status === 'loading') return <AuthPending />
  if (!user) return <Navigate to={loginPathFor(pathname, search)} replace />

  if (user.role !== 'admin') {
    return (
      <div className="page page--narrow">
        <div className="cv-card empty-state auth-denied">
          <span className="empty-state__icon" aria-hidden="true">
            <ShieldIcon size={30} />
          </span>
          <h1>Admins only</h1>
          <p>
            The dashboard is for city staff. You are signed in as <strong>{user.email}</strong>, which does not have
            admin access.
          </p>
          <div className="page-actions">
            <Link to="/" className="cv-btn cv-btn--primary">
              Go to home
            </Link>
            <Link to="/my-complaints" className="cv-btn cv-btn--secondary">
              My complaints
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return children ?? <Outlet />
}
