import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** "Sign out? You have an unsent report draft." (spec §8.6). Loaded lazily by AuthProvider. */
export default function SignOutConfirmDialog({ open, onOpenChange, onConfirm }) {
  const { t } = useTranslation('common')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('auth.signOutConfirmTitle')}</DialogTitle>
          <DialogDescription>{t('auth.signOutConfirmBody')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm}>
            {t('auth.signOut')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
