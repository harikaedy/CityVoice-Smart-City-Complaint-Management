import { Navigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogIn } from 'lucide-react'
import { AuthPending } from '@/components/auth/AuthPending.jsx'
import { DemoSignInForm } from '@/components/auth/DemoSignInForm.jsx'
import { AuthNotice, GoogleSignInButton } from '@/components/auth/GoogleSignInButton.jsx'
import { isSafeNext, postLoginPath } from '@/components/auth/redirect.js'
import { useAuth } from '@/components/auth/useAuth.js'

/**
 * /login — for officials and deep links that need a session (spec §7.4).
 * After sign-in: a safe ?next= wins, else admins → /admin, citizens → /.
 */
export default function LoginPage() {
  const { t } = useTranslation('common')
  const { user, status, config, configError } = useAuth()
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next')

  if (status === 'loading') return <AuthPending />

  // Covers both "already signed in" and "just signed in" (the user state flips).
  if (user) return <Navigate to={postLoginPath(user, next)} replace />

  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <section
        aria-labelledby="login-title"
        className="grid w-full max-w-md gap-5 rounded-2xl border bg-card p-6 text-card-foreground shadow-card sm:p-8"
      >
        <div className="grid justify-items-center gap-2 text-center">
          <span
            className="grid size-12 place-items-center rounded-xl bg-primary-gradient text-primary-gradient-foreground shadow-glow"
            aria-hidden="true"
          >
            <LogIn className="size-6" strokeWidth={1.75} />
          </span>
          <h1 id="login-title" className="text-2xl font-semibold">
            {t('auth.loginTitle')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('auth.loginLead')}</p>
        </div>

        {isSafeNext(next) && (
          <p className="rounded-lg bg-primary-soft px-3 py-2 text-center text-sm text-primary-text" role="status">
            {t('auth.loginNext')}
          </p>
        )}

        {configError ? (
          <AuthNotice tone="error" title={t('auth.configError')}>
            {t('auth.configErrorHint')}
          </AuthNotice>
        ) : (
          <GoogleSignInButton />
        )}

        <p className="text-center text-xs text-muted-foreground">{t('auth.privacy')}</p>

        {config.devLoginEnabled && <DemoSignInForm />}
      </section>
    </div>
  )
}
