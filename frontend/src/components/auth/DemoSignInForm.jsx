import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthNotice } from './GoogleSignInButton.jsx'
import { authErrorMessage } from './messages.js'
import { useAuth } from './useAuth.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Demo sign-in (only when the backend has AUTH_DEV_LOGIN=true). Validates on
 * blur and on submit; never navigates — `onSignedIn(user)` is called instead.
 */
export function DemoSignInForm({ onSignedIn }) {
  const { t } = useTranslation('common')
  const { devLogin } = useAuth()
  const uid = useId()
  const emailId = `${uid}-email`
  const nameId = `${uid}-name`
  const emailErrorId = `${uid}-email-error`
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const emailRef = useRef(null)

  const validate = (value) => {
    const trimmed = value.trim()
    if (!trimmed) return t('auth.emailRequired')
    if (!EMAIL_RE.test(trimmed)) return t('auth.emailInvalid')
    return ''
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const error = validate(email)
    if (error) {
      setEmailError(error)
      emailRef.current?.focus()
      return
    }
    setEmailError('')
    setFormError('')
    setSubmitting(true)
    try {
      const user = await devLogin(email.trim(), name.trim() || undefined)
      onSignedIn?.(user)
    } catch (err) {
      setFormError(authErrorMessage(err, 'dev'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section aria-labelledby={`${uid}-title`} className="grid gap-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        {t('auth.or')}
        <span className="h-px flex-1 bg-border" />
      </div>
      <div>
        <h3 id={`${uid}-title`} className="text-sm font-semibold">
          {t('auth.demoTitle')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('auth.demoHint')}</p>
      </div>

      <form className="grid gap-3" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-1.5">
          <Label htmlFor={emailId}>{t('auth.email')}</Label>
          <Input
            ref={emailRef}
            id={emailId}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (emailError) setEmailError('')
            }}
            onBlur={() => email && setEmailError(validate(email))}
            aria-required="true"
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? emailErrorId : undefined}
            className="h-11 sm:h-9"
          />
          {emailError && (
            <p id={emailErrorId} className="text-xs text-critical-text">
              {emailError}
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={nameId}>
            {t('auth.name')} <span className="font-normal text-muted-foreground">({t('actions.optional')})</span>
          </Label>
          <Input
            id={nameId}
            name="name"
            type="text"
            autoComplete="name"
            placeholder={t('auth.namePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 sm:h-9"
          />
        </div>

        {formError && (
          <AuthNotice tone="error" title={t('auth.demoFailed')}>
            {formError}
          </AuthNotice>
        )}

        <Button type="submit" variant="outline" className="w-full" disabled={submitting}>
          {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          {submitting ? t('auth.signingIn') : t('auth.demoSubmit')}
        </Button>
      </form>
    </section>
  )
}
