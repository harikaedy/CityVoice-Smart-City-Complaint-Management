import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { LogIn } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DemoSignInForm } from './DemoSignInForm.jsx'
import { AuthNotice, GoogleSignInButton } from './GoogleSignInButton.jsx'
import { useAuth } from './useAuth.js'

/**
 * Sign-in over the current page (spec §7.1, §7.4). It never navigates: after a
 * successful sign-in it closes itself (`onOpenChange(false)`) and then calls
 * `onSignedIn(user)`, so the caller can resume what it was doing (e.g. submit
 * the pending report with the same idempotency key). Closing it without
 * signing in leaves the page — and any draft — untouched.
 *
 *   <SignInDialog
 *     open={open}
 *     onOpenChange={setOpen}
 *     reason={t('report.signInToSubmit', { ns: 'citizen' })}
 *     onSignedIn={(user) => submit()}
 *   />
 */
export function SignInDialog({ open, onOpenChange, onSignedIn, reason }) {
  const { t } = useTranslation('common')
  const { config, configError } = useAuth()

  const handleSignedIn = useCallback(
    (user) => {
      onOpenChange?.(false)
      onSignedIn?.(user)
    },
    [onOpenChange, onSignedIn],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center text-center sm:text-center">
          <span
            className="mb-1 grid size-11 place-items-center rounded-xl bg-primary-gradient text-primary-gradient-foreground shadow-glow"
            aria-hidden="true"
          >
            <LogIn className="size-5" strokeWidth={1.75} />
          </span>
          <DialogTitle className="text-xl">{t('auth.signInTitle')}</DialogTitle>
          <DialogDescription>{reason || t('auth.signInReasonDefault')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          {configError ? (
            <AuthNotice tone="error" title={t('auth.configError')}>
              {t('auth.configErrorHint')}
            </AuthNotice>
          ) : (
            // Only mounted while open, so the GIS callback belongs to this dialog.
            open && <GoogleSignInButton onSignedIn={handleSignedIn} />
          )}

          <p className="text-center text-xs text-muted-foreground">{t('auth.privacy')}</p>

          {config.devLoginEnabled && <DemoSignInForm onSignedIn={handleSignedIn} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
