import { useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Field, describedBy } from '../components/Field.jsx'
import { AlertIcon } from '../components/Icons.jsx'
import { Spinner } from '../components/Spinner.jsx'
import { AuthPending } from '../components/auth/AuthPending.jsx'
import { LockIcon } from '../components/auth/AuthIcons.jsx'
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton.jsx'
import { authErrorMessage } from '../components/auth/messages.js'
import { isSafeNext, postLoginPath } from '../components/auth/redirect.js'
import { useAuth } from '../components/auth/useAuth.js'
import './Login.css'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function Login() {
  const { user, status, config, configError } = useAuth()
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next')

  if (status === 'loading') return <AuthPending />

  // Covers both "already signed in" and "just signed in" (the user state flips).
  if (user) return <Navigate to={postLoginPath(user, next)} replace />

  return (
    <div className="page page--narrow login">
      <section className="cv-card login-card" aria-labelledby="login-title">
        <span className="login-card__icon" aria-hidden="true">
          <LockIcon size={28} />
        </span>
        <span className="page-eyebrow">CityVoice account</span>
        <h1 id="login-title">Sign in</h1>
        <p className="login-card__lead">Sign in to report and track your complaints.</p>

        {isSafeNext(next) && (
          <p className="login-card__next" role="status">
            Please sign in to continue to that page.
          </p>
        )}

        {configError && (
          <div className="cv-banner cv-banner--error login-card__banner" role="alert">
            <AlertIcon className="cv-banner__icon" size={20} />
            <div>
              <strong>We couldn't load the sign-in settings.</strong>
              <span>CityVoice may be offline. Refresh the page to try again.</span>
            </div>
          </div>
        )}

        {!configError && (
          <div className="login-card__google">
            <GoogleSignInButton />
          </div>
        )}

        <p className="login-card__privacy">
          We only use your Google name, email and photo to link complaints to your account.
        </p>

        {config.devLoginEnabled && <DemoSignIn />}
      </section>
    </div>
  )
}

function DemoSignIn() {
  const { devLogin } = useAuth()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const emailRef = useRef(null)

  async function handleSubmit(e) {
    e.preventDefault()
    const trimmedEmail = email.trim()
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(trimmedEmail ? 'Please enter a valid email address.' : 'Please enter an email address.')
      emailRef.current?.focus()
      return
    }
    setEmailError('')
    setFormError('')
    setSubmitting(true)
    try {
      await devLogin(trimmedEmail, name.trim() || undefined)
      // On success the user state changes and <Login> redirects; nothing else to do.
    } catch (err) {
      setFormError(authErrorMessage(err, 'dev'))
      setSubmitting(false)
    }
  }

  return (
    <section className="demo-signin" aria-labelledby="demo-signin-title">
      <div className="demo-signin__divider" aria-hidden="true">
        <span>or</span>
      </div>
      <h2 id="demo-signin-title" className="demo-signin__title">
        Demo sign-in
      </h2>
      <p className="demo-signin__hint">For local demos only. No password is checked.</p>

      <form className="demo-signin__form" onSubmit={handleSubmit} noValidate>
        <Field id="demo-email" label="Email" required error={emailError}>
          <input
            ref={emailRef}
            id="demo-email"
            name="email"
            type="email"
            className="cv-input"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (emailError) setEmailError('')
            }}
            aria-required="true"
            aria-invalid={Boolean(emailError)}
            aria-describedby={describedBy('demo-email', { error: emailError })}
          />
        </Field>

        <Field id="demo-name" label="Name" optionalText="(optional)">
          <input
            id="demo-name"
            name="name"
            type="text"
            className="cv-input"
            autoComplete="name"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>

        {formError && (
          <div className="cv-banner cv-banner--error" role="alert">
            <AlertIcon className="cv-banner__icon" size={20} />
            <div>
              <strong>Demo sign-in failed</strong>
              <span>{formError}</span>
            </div>
          </div>
        )}

        <button type="submit" className="cv-btn cv-btn--secondary cv-btn--block" disabled={submitting}>
          {submitting && <Spinner size={18} />}
          {submitting ? 'Signing in…' : 'Sign in with demo account'}
        </button>
      </form>
    </section>
  )
}
