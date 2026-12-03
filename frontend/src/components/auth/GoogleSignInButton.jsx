import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Info, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTheme } from '@/app/theme/theme-context.js'
import { authErrorMessage } from './messages.js'
import { useAuth } from './useAuth.js'

const GSI_SRC = 'https://accounts.google.com/gsi/client'

// One script tag and one load promise for the whole app, however many times the
// button mounts. Cleared on failure so "Try again" can request the script afresh.
let gsiPromise = null

function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google)
  if (gsiPromise) return gsiPromise

  gsiPromise = new Promise((resolve, reject) => {
    let script = document.querySelector(`script[src="${GSI_SRC}"]`)
    if (!script) {
      script = document.createElement('script')
      script.src = GSI_SRC
      script.async = true
      script.defer = true
      document.head.appendChild(script)
    }

    const fail = () => {
      gsiPromise = null
      script.remove()
      reject(new Error('Google Identity Services failed to load'))
    }

    script.addEventListener('load', () => {
      if (window.google?.accounts?.id) resolve(window.google)
      else fail()
    })
    script.addEventListener('error', fail)
  })

  return gsiPromise
}

/** Small inline banner used by the sign-in UI. */
export function AuthNotice({ tone = 'info', title, children, action }) {
  const Icon = tone === 'error' ? AlertCircle : Info
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'flex w-full gap-3 rounded-lg border border-critical/30 bg-critical-bg p-3 text-left text-sm text-critical-text'
          : 'flex w-full gap-3 rounded-lg border bg-muted p-3 text-left text-sm text-foreground'
      }
    >
      <Icon className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <div className="grid gap-1">
        <strong className="font-semibold">{title}</strong>
        {children ? <span className={tone === 'error' ? '' : 'text-muted-foreground'}>{children}</span> : null}
        {action}
      </div>
    </div>
  )
}

/**
 * Google Identity Services button (popup mode). Signs in through AuthProvider;
 * `onSignedIn(user)` runs after the session cookie is set. Never navigates.
 */
export function GoogleSignInButton({ onSignedIn }) {
  const { t, i18n } = useTranslation('common')
  const { resolved } = useTheme()
  const { config, signInWithGoogle } = useAuth()
  const clientId = config.googleClientId
  const containerRef = useRef(null)
  const onSignedInRef = useRef(onSignedIn)
  const [scriptState, setScriptState] = useState('loading') // loading | ready | error
  const [signInError, setSignInError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const locale = i18n.language === 'ta' ? 'ta' : 'en'

  useEffect(() => {
    onSignedInRef.current = onSignedIn
  }, [onSignedIn])

  useEffect(() => {
    if (!clientId) return undefined
    let cancelled = false

    loadGoogleIdentity()
      .then((google) => {
        if (cancelled || !containerRef.current) return
        // initialize() replaces the global callback, so the newest mounted button wins.
        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          callback: async ({ credential }) => {
            setSignInError('')
            setBusy(true)
            try {
              const user = await signInWithGoogle(credential)
              onSignedInRef.current?.(user)
            } catch (err) {
              setSignInError(authErrorMessage(err, 'google'))
            } finally {
              setBusy(false)
            }
          },
        })
        // Re-rendered when the theme or language changes.
        containerRef.current.replaceChildren()
        google.accounts.id.renderButton(containerRef.current, {
          theme: resolved === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'pill',
          locale,
        })
        setScriptState('ready')
      })
      .catch(() => {
        if (!cancelled) setScriptState('error')
      })

    return () => {
      cancelled = true
    }
  }, [clientId, signInWithGoogle, attempt, resolved, locale])

  if (!clientId) {
    return (
      <AuthNotice title={t('auth.googleNotConfigured')}>
        <code className="font-mono text-xs">{t('auth.googleNotConfiguredHint')}</code>
      </AuthNotice>
    )
  }

  return (
    <div className="grid w-full justify-items-center gap-3">
      {/* GIS renders its own button (an iframe) into this element. */}
      <div ref={containerRef} className="flex min-h-11 justify-center" hidden={scriptState === 'error'} />

      {scriptState === 'loading' && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t('auth.googleLoading')}
        </p>
      )}

      {busy && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t('auth.signingIn')}
        </p>
      )}

      {scriptState === 'error' && (
        <AuthNotice
          tone="error"
          title={t('auth.googleLoadFailed')}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 w-fit"
              onClick={() => {
                setScriptState('loading')
                setAttempt((n) => n + 1)
              }}
            >
              {t('actions.retry')}
            </Button>
          }
        >
          {t('auth.googleLoadFailedHint')}
        </AuthNotice>
      )}

      {signInError && (
        <AuthNotice tone="error" title={t('auth.signInFailed')}>
          {signInError}
        </AuthNotice>
      )}
    </div>
  )
}
