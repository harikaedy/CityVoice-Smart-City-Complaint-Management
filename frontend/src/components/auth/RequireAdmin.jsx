import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AuthPending } from './AuthPending.jsx'
import { loginPathFor } from './redirect.js'
import { useAuth } from './useAuth.js'

/**
 * Admin-only content. Signed out → /login?next=…; a signed-in citizen sees an
 * explanation instead of a redirect, so there is no bounce loop.
 */
export function RequireAdmin({ children }) {
  const { t } = useTranslation('common')
  const { user, status } = useAuth()
  const { pathname, search } = useLocation()

  if (status === 'loading') return <AuthPending />
  if (!user) return <Navigate to={loginPathFor(pathname, search)} replace />

  if (user.role !== 'admin') {
    return (
      <main id="main" className="grid min-h-dvh place-items-center bg-background p-4">
        <section
          className="grid w-full max-w-md justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-card"
          aria-labelledby="admins-only-title"
        >
          <span className="grid size-12 place-items-center rounded-xl bg-warning-bg text-warning-text" aria-hidden="true">
            <ShieldAlert className="size-6" strokeWidth={1.75} />
          </span>
          <h1 id="admins-only-title" className="text-xl font-semibold">
            {t('auth.adminsOnly')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('auth.adminsOnlyBody', { email: user.email })}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button asChild variant="primary">
              <Link to="/">{t('actions.goHome')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/mine">{t('auth.myComplaints')}</Link>
            </Button>
          </div>
        </section>
      </main>
    )
  }

  return children ?? <Outlet />
}
