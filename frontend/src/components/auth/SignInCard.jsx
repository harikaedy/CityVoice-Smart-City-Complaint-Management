import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SignInDialog } from './SignInDialog.jsx'

/**
 * Inline "Sign in to see your complaints" card (spec §7.4) for pages that need
 * a user but must not redirect (Mine, Me). Opens <SignInDialog>; when sign-in
 * succeeds the auth state flips and the page re-renders with the user.
 */
export function SignInCard({ title, body, reason, onSignedIn, className = '' }) {
  const { t } = useTranslation('common')
  const [open, setOpen] = useState(false)
  const titleId = useId()

  return (
    <section
      className={`mx-auto grid w-full max-w-md justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-card ${className}`}
      aria-labelledby={titleId}
    >
      <span className="grid size-12 place-items-center rounded-xl bg-primary-soft text-primary-text" aria-hidden="true">
        <LockKeyhole className="size-6" strokeWidth={1.75} />
      </span>
      <h2 id={titleId} className="text-lg font-semibold">
        {title || t('auth.inlineTitle')}
      </h2>
      <p className="text-sm text-muted-foreground">{body || t('auth.inlineBody')}</p>
      <Button type="button" variant="primary" className="mt-2 min-w-40" onClick={() => setOpen(true)}>
        {t('auth.signIn')}
      </Button>
      <SignInDialog open={open} onOpenChange={setOpen} reason={reason} onSignedIn={onSignedIn} />
    </section>
  )
}
