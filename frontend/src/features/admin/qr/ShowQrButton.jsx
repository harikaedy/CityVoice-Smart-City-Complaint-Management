import { Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, QrCode } from 'lucide-react'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { notify } from '@/lib/notify.js'

const QrCodeImage = lazyWithRetry(() => import('./QrCodeImage.jsx'))

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1']

// The address encoded in the QR. Set VITE_PUBLIC_URL (e.g. the tunnel URL) in
// .env.local; when unset, the origin the page is opened from is used.
const CONFIGURED_URL = import.meta.env.VITE_PUBLIC_URL?.trim() ?? ''

function isLocalUrl(value) {
  try {
    return LOCAL_HOSTS.includes(new URL(value).hostname)
  } catch {
    return false
  }
}

/**
 * "Show QR" (spec §3): the site's public address as a QR code, so judges can scan
 * the dev-tunnel URL with their phones, plus a copyable link.
 */
export function ShowQrButton() {
  const { t } = useTranslation('official')
  const [open, setOpen] = useState(false)
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const url = (CONFIGURED_URL || origin).replace(/\/+$/, '')
  const isLocal = isLocalUrl(url)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      notify.success(t('toast.linkCopied', { ns: 'common' }))
    } catch {
      notify.error(t('toast.copyFailed', { ns: 'common' }))
    }
  }

  return (
    <>
      <Button type="button" variant="soft" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <QrCode aria-hidden="true" />
        {t('qr.button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('qr.title')}</DialogTitle>
            <DialogDescription>{t('qr.description')}</DialogDescription>
          </DialogHeader>
          {open ? (
            <Suspense fallback={<Skeleton className="mx-auto size-[248px] rounded-xl" />}>
              <QrCodeImage value={url} title={t('qr.imageTitle', { url })} />
            </Suspense>
          ) : null}
          <div className="flex gap-2">
            <Input
              readOnly
              value={url}
              aria-label={t('qr.urlLabel')}
              onFocus={(event) => event.target.select()}
              className="h-11 font-mono text-sm sm:h-9"
            />
            <Button type="button" variant="primary" onClick={copy}>
              <Copy aria-hidden="true" />
              {t('qr.copy')}
            </Button>
          </div>
          {isLocal ? (
            <p role="note" className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-text">
              {t('qr.localHint')}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
