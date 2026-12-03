import { useEffect, useRef, useState } from 'react'
import { AlertIcon } from '../Icons.jsx'
import { Spinner } from '../Spinner.jsx'
import { authErrorMessage } from './messages.js'
import { useAuth } from './useAuth.js'
import './auth.css'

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

export function GoogleSignInButton() {
  const { config, signInWithGoogle } = useAuth()
  const clientId = config.googleClientId
  const containerRef = useRef(null)
  const [scriptState, setScriptState] = useState('loading') // loading | ready | error
  const [signInError, setSignInError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!clientId) return undefined
    let cancelled = false

    loadGoogleIdentity()
      .then((google) => {
        if (cancelled || !containerRef.current) return
        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          callback: async ({ credential }) => {
            setSignInError('')
            setBusy(true)
            try {
              await signInWithGoogle(credential)
            } catch (err) {
              setSignInError(authErrorMessage(err, 'google'))
            } finally {
              setBusy(false)
            }
          },
        })
        google.accounts.id.renderButton(containerRef.current, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'pill',
        })
        setScriptState('ready')
      })
      .catch(() => {
        if (!cancelled) setScriptState('error')
      })

    return () => {
      cancelled = true
    }
  }, [clientId, signInWithGoogle, attempt])

  if (!clientId) {
    return (
      <div className="cv-banner cv-banner--info auth-notice" role="status">
        <AlertIcon className="cv-banner__icon" size={20} />
        <div>
          <strong>Google sign-in isn't configured yet.</strong>
          <span>
            Set <code>GOOGLE_CLIENT_ID</code> in <code>backend/.env</code> and restart the backend.
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="google-signin">
      {/* GIS renders its own button (an iframe) into this element. */}
      <div ref={containerRef} className="google-signin__slot" hidden={scriptState === 'error'} />

      {scriptState === 'loading' && (
        <p className="google-signin__status" role="status">
          <Spinner size={18} />
          <span>Loading Google sign-in…</span>
        </p>
      )}

      {busy && (
        <p className="google-signin__status" role="status">
          <Spinner size={18} />
          <span>Signing you in…</span>
        </p>
      )}

      {scriptState === 'error' && (
        <div className="cv-banner cv-banner--error" role="alert">
          <AlertIcon className="cv-banner__icon" size={20} />
          <div className="auth-error">
            <strong>We couldn't load Google sign-in.</strong>
            <span>Check your connection, or allow accounts.google.com if a blocker is on, then try again.</span>
            <button
              type="button"
              className="cv-btn cv-btn--secondary auth-error__retry"
              onClick={() => {
                setScriptState('loading')
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {signInError && (
        <div className="cv-banner cv-banner--error" role="alert">
          <AlertIcon className="cv-banner__icon" size={20} />
          <div className="auth-error">
            <strong>Sign-in didn't go through</strong>
            <span>{signInError}</span>
          </div>
        </div>
      )}
    </div>
  )
}
