import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Link2, Link2Off, Loader2, Share2 } from 'lucide-react'
import { createShareLink, revokeShareLink } from '@/api/client.js'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { notify } from '@/lib/notify.js'
import { copyText, shareUrl } from '@/features/report/clipboard.js'

/**
 * Share menu on the detail view (spec §7.2): create + copy the public link,
 * or revoke it (confirmed — it's destructive, spec §8.6). Revoking is
 * optimistic: the link disappears at once and comes back if the call fails.
 */
export function ShareMenu({ ticketId }) {
  const { t } = useTranslation('citizen')
  const [url, setUrl] = useState(null) // known active link (null = unknown / none)
  const [manual, setManual] = useState(false) // clipboard failed: show the URL to copy by hand
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  async function copyLink() {
    setBusy(true)
    try {
      // Returns the existing active link if there is one, so this is safe to repeat.
      const { token } = await createShareLink(ticketId)
      const link = shareUrl(token)
      setUrl(link)
      if (await copyText(link)) {
        setManual(false)
        notify.success(t('toast.linkCopied', { ns: 'common' }))
      } else {
        setManual(true)
      }
    } catch (err) {
      notify.error(err)
    } finally {
      setBusy(false)
    }
  }

  async function revoke() {
    const previous = url
    setConfirmOpen(false)
    setUrl(null)
    setManual(false)
    try {
      await revokeShareLink(ticketId)
      notify.success(t('toast.shareRevoked', { ns: 'common' }))
    } catch (err) {
      setUrl(previous)
      notify.error(err, {
        action: { label: t('actions.retry', { ns: 'common' }), onClick: () => setConfirmOpen(true) },
      })
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="soft" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Share2 aria-hidden="true" />}
            {t('share.button')}
            <ChevronDown className="size-4 opacity-70" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={copyLink} className="min-h-11 sm:min-h-9">
            <Link2 aria-hidden="true" />
            <span className="grid">
              <span>{url ? t('share.copy') : t('share.create')}</span>
              <span className="text-xs text-muted-foreground">{t('share.createHint')}</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmOpen(true)} className="min-h-11 sm:min-h-9">
            <Link2Off aria-hidden="true" />
            {t('share.revoke')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {manual && url && (
        <div className="grid w-full gap-1.5 basis-full">
          <label htmlFor={`share-url-${ticketId}`} className="text-xs text-muted-foreground">
            {t('share.manualCopy')}
          </label>
          <Input
            id={`share-url-${ticketId}`}
            readOnly
            value={url}
            autoFocus
            onFocus={(event) => event.target.select()}
            className="h-11 font-mono text-xs sm:h-9"
          />
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('share.revokeTitle')}</DialogTitle>
            <DialogDescription>{t('share.revokeBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t('actions.cancel', { ns: 'common' })}
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" onClick={revoke}>
              {t('share.revokeConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
