import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { AuthPending } from './AuthPending.jsx'
import { loginPathFor } from './redirect.js'
import { useAuth } from './useAuth.js'

/**
 * Renders children (or nested routes) only for a signed-in user; otherwise sends
 * them to /login?next=…. Citizen pages don't use this (they show <SignInCard>);
 * it's for deep links that genuinely need a session.
 */
export function RequireAuth({ children }) {
  const { user, status } = useAuth()
  const { pathname, search } = useLocation()

  if (status === 'loading') return <AuthPending />
  if (!user) return <Navigate to={loginPathFor(pathname, search)} replace />
  return children ?? <Outlet />
}
