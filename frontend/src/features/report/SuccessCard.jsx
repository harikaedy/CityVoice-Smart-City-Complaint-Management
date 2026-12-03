import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Check, Loader2, Plus, Share2 } from 'lucide-react'
import { createShareLink } from '@/api/client.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { notify } from '@/lib/notify.js'
import { copyText, shareUrl } from './clipboard.js'
import { CopyButton } from './CopyButton.jsx'
import { safePhotoUrl } from './photo-utils.js'
import { TriageSummary } from './TriageSummary.jsx'

/**
 * What the report box turns into after a successful submit (spec §7.1.5):
 * ticket (copyable), the AI result, Track it, Share, Report another.
 */
export function SuccessCard({ complaint, onReset }) {
  const { t } = useTranslation('citizen')
  const headingRef = useRef(null)
  const [share, setShare] = useState({ status: 'idle', url: null }) // idle | loading | copied | manual
  const ticketId = complaint.ticketId
  const photoUrl = safePhotoUrl(complaint.photo?.url)

  // Move focus to the result so keyboard and screen-reader users land on it.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  async function handleShare() {
    setShare({ status: 'loading', url: null })
    try {
      const { token } = await createShareLink(ticketId)
      const url = shareUrl(token)
      if (await copyText(url)) {
        setShare({ status: 'copied', url })
        notify.success(t('toast.linkCopied', { ns: 'common' }))
      } else {
        setShare({ status: 'manual', url })
      }
    } catch (err) {
      setShare({ status: 'idle', url: null })
      notify.error(err)
    }
  }

  return (
    <section
      aria-labelledby="report-success-title"
      className="grid gap-5 rounded-2xl border bg-card p-5 shadow-card sm:p-6"
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="grid size-12 shrink-0 animate-in place-items-center rounded-full bg-success-bg text-success-text duration-300 zoom-in-50 fade-in-0"
        >
          <Check className="size-6 animate-in duration-500 zoom-in-0 fade-in-0" strokeWidth={2.5} />
        </span>
        <div className="grid min-w-0 gap-1">
          <h2
            id="report-success-title"
            ref={headingRef}
            tabIndex={-1}
            className="text-lg font-semibold outline-none sm:text-xl"
          >
            {t('success.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('success.body')}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background px-4 py-3">
        <div className="grid">
          <span className="text-xs text-muted-foreground">{t('success.ticketLabel')}</span>
          <span className="font-mono text-xl font-semibold tracking-tight">{ticketId}</span>
        </div>
        <CopyButton text={ticketId} label={t('success.copyTicket', { ticketId })} />
      </div>

      {photoUrl && (
        <div className="flex items-center gap-3 rounded-xl border bg-background p-3">
          <img
            src={photoUrl}
            alt={t('success.photoAlt')}
            width={56}
            height={56}
            loading="lazy"
            className="size-14 shrink-0 rounded-lg border object-cover"
          />
          <span className="text-sm text-muted-foreground">{t('success.photoAttached')}</span>
        </div>
      )}

      <div className="grid gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('success.aiTitle')}</h3>
        <TriageSummary
          category={complaint.category}
          department={complaint.department}
          urgency={complaint.urgency}
          provider={complaint.triage?.provider}
          pending={complaint.triage?.pending || complaint.triage?.source === 'fallback'}
          summary={complaint.aiSummary}
        />
        {complaint.triage?.pending && <p className="text-xs text-muted-foreground">{t('success.pendingHint')}</p>}
      </div>

      {share.status === 'manual' && share.url && (
        <div className="grid gap-1.5">
          <label htmlFor="report-share-url" className="text-xs text-muted-foreground">
            {t('share.manualCopy')}
          </label>
          <Input
            id="report-share-url"
            readOnly
            value={share.url}
            onFocus={(event) => event.target.select()}
            className="h-11 font-mono text-xs sm:h-9"
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="primary">
          <Link to={`/mine/${encodeURIComponent(ticketId)}`}>
            {t('success.track')}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
        <Button type="button" variant="soft" onClick={handleShare} disabled={share.status === 'loading'}>
          {share.status === 'loading' ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : share.status === 'copied' ? (
            <Check aria-hidden="true" />
          ) : (
            <Share2 aria-hidden="true" />
          )}
          {share.status === 'copied' ? t('share.copied') : t('share.button')}
        </Button>
        <Button type="button" variant="ghost" onClick={onReset}>
          <Plus aria-hidden="true" />
          {t('success.another')}
        </Button>
      </div>
    </section>
  )
}
