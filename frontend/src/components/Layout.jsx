import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import { BrandMark } from './Icons.jsx'
import { LogOutIcon } from './auth/AuthIcons.jsx'
import { Avatar } from './auth/Avatar.jsx'
import { useAuth } from './auth/useAuth.js'
import './Layout.css'

const SIGNED_IN_NAV = [
  { to: '/submit', label: 'Report an issue' },
  { to: '/my-complaints', label: 'My complaints' },
  { to: '/track', label: 'Track' },
]

const ADMIN_NAV = [{ to: '/admin', label: 'Admin dashboard' }]

export function Layout() {
  const { user, status, signOut } = useAuth()
  const { pathname } = useLocation()
  const isAdmin = user?.role === 'admin'
  const nav = user ? [...SIGNED_IN_NAV, ...(isAdmin ? ADMIN_NAV : [])] : []

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>

      <header className="site-header">
        <div className="site-header__inner">
          <Link to="/" className="brand" aria-label="CityVoice home">
            <span className="brand__mark">
              <BrandMark size={36} />
            </span>
            <span className="brand__text">
              <span className="brand__name">CityVoice</span>
              <span className="brand__tagline">Smart public complaint management</span>
            </span>
          </Link>

          {nav.length > 0 && (
            <nav className="site-nav" aria-label="Main">
              {nav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          )}

          <div className="site-user">
            {status === 'loading' ? (
              <span className="site-user__placeholder" aria-hidden="true" />
            ) : user ? (
              <>
                <div className="site-user__identity">
                  <Avatar user={user} size={34} />
                  <div className="site-user__text">
                    <span className="site-user__name" title={user.email}>
                      {user.name || user.email}
                    </span>
                    <span className={`site-user__role${isAdmin ? ' is-admin' : ''}`}>
                      <span className="sr-only">Role: </span>
                      {isAdmin ? 'Admin' : 'Citizen'}
                    </span>
                  </div>
                </div>
                <button type="button" className="site-user__signout" onClick={signOut}>
                  <LogOutIcon size={18} />
                  <span className="site-user__signout-text">Sign out</span>
                </button>
              </>
            ) : (
              <Link to="/login" className="site-user__signin">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="site-main" tabIndex={-1}>
        {/* A crashing page shows a fallback here; header and nav stay usable,
            and navigating elsewhere clears the error. */}
        <ErrorBoundary variant="page" resetKeys={[pathname]}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <footer className="site-footer">
        <div className="site-footer__inner">
          <span>
            <strong>CityVoice</strong> · Citizen complaint portal
          </span>
          <span className="site-footer__meta">
            AI-assisted triage · Every complaint gets a ticket ID you can track
          </span>
        </div>
      </footer>
    </div>
  )
}
