import { Link, NavLink, Outlet } from 'react-router-dom'
import { BrandMark } from './Icons.jsx'
import './Layout.css'

const NAV = [
  { to: '/submit', label: 'Report an issue' },
  { to: '/track', label: 'Track' },
  { to: '/admin', label: 'Admin dashboard' },
]

export function Layout() {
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

          <nav className="site-nav" aria-label="Main">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main id="main" className="site-main" tabIndex={-1}>
        <Outlet />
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
