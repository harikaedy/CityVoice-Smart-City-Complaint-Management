import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Copy,
  ExternalLink,
  Image,
  LoaderCircle,
  MapPin,
  RotateCcw,
  SearchX,
  Sparkles,
  Undo2,
} from 'lucide-react'
import { STATUS_TRANSITIONS } from '@/api/constants.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/page'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format.js'
import {
  categoryLabel,
  departmentLabel,
  statusLabel,
  statusTone,
  urgencyLabel,
  urgencyTone,
} from '@/lib/labels.js'
import { notify } from '@/lib/notify.js'
import { cn } from '@/lib/utils'
import { safePhotoUrl } from '@/features/report/photo-utils.js'

const ACTION_KEYS = {
  'In Progress': 'drawer.markInProgress',
  Resolved: 'drawer.markResolved',
}

const DOT_TONE = {
  primary: 'bg-primary',
  warning: 'bg-warning',
  success: 'bg-success',
  critical: 'bg-critical',
  neutral: 'bg-muted-foreground',
}

const PROVIDER_NAMES = { groq: 'Groq', gemini: 'Gemini', mistral: 'Mistral', openai: 'OpenAI' }

const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\//i.test(value)

function osmUrl({ lat, lng }) {
  const la = Number(lat).toFixed(6)
  const ln = Number(lng).toFixed(6)
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${ln}#map=17/${la}/${ln}`
}

function Section({ title, children, className }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('grid gap-2', className)}>
      <h3 id={id} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  )
}

function DetailRow({ label, children }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function StatusControl({ complaint, shownStatus, pending, saving, onChange, onUndo }) {
  const { t } = useTranslation('official')
  const moves = STATUS_TRANSITIONS[shownStatus] ?? []

  return (
    <Section title={t('drawer.status')}>
      <div className="grid gap-3 rounded-xl border bg-background/60 p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('drawer.currentStatus')}</span>
          <Badge variant={statusTone(shownStatus)}>
            {saving ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
            {!saving && pending ? <Clock aria-hidden="true" /> : null}
            {statusLabel(t, shownStatus)}
          </Badge>
        </div>

        {moves.length > 0 ? (
          <div role="group" aria-label={t('drawer.moveTo')} className="flex flex-wrap gap-2">
            {moves.map((to) => {
              const reopen = shownStatus === 'Resolved' && to === 'In Progress'
              return (
                <Button
                  key={to}
                  type="button"
                  variant={to === 'Resolved' ? 'primary' : 'soft'}
                  onClick={() => onChange(complaint.ticketId, shownStatus, to)}
                >
                  {reopen ? <RotateCcw aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
                  {reopen ? t('drawer.reopen') : t(ACTION_KEYS[to])}
                </Button>
              )
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('drawer.noMoves')}</p>
        )}

        <div aria-live="polite" className="min-h-0 text-sm">
          {pending ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-bg px-3 py-2 text-warning-text">
              <span className="flex items-center gap-2">
                <Clock className="size-4" aria-hidden="true" />
                {t('drawer.pendingHint')}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={onUndo}>
                <Undo2 aria-hidden="true" />
                {t('toast.undo', { ns: 'common' })}
              </Button>
            </div>
          ) : saving ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {t('table.saving')}
            </p>
          ) : null}
        </div>
      </div>
    </Section>
  )
}

function TriageCard({ complaint }) {
  const { t, i18n } = useTranslation('official')
  const triage = complaint.triage ?? {}
  const provider = triage.provider ? (PROVIDER_NAMES[triage.provider] ?? triage.provider) : null
  const isAi = triage.source === 'ai'

  return (
    <Section title={t('drawer.triage.title')}>
      <div className="grid gap-2 rounded-xl border bg-primary-soft/40 p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="grid size-7 place-items-center rounded-lg bg-primary-soft text-primary-text" aria-hidden="true">
            <Sparkles className="size-4" strokeWidth={1.75} />
          </span>
          <span className="font-medium">
            {isAi
              ? t('drawer.triage.byProvider', { provider: provider ?? t('drawer.triage.unknownProvider') })
              : t('drawer.triage.fallback')}
          </span>
          {typeof triage.latencyMs === 'number' ? (
            <span className="font-mono text-xs text-muted-foreground">
              {t('drawer.triage.latency', { ms: formatNumber(triage.latencyMs, i18n.language) })}
            </span>
          ) : null}
        </div>
        {triage.pending ? (
          <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-text">
            <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t('drawer.triage.pending')}
          </p>
        ) : null}
        {complaint.aiSummary ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('drawer.triage.summary')}: </span>
            <span lang="en">{complaint.aiSummary}</span>
          </p>
        ) : null}
      </div>
    </Section>
  )
}

/** Status history, oldest first; a pending (unsent) change is shown at the end. */
function Timeline({ complaint, shownStatus, pending }) {
  const { t, i18n } = useTranslation('official')
  const lng = i18n.language
  const raw = Array.isArray(complaint.statusHistory) ? complaint.statusHistory : []
  const history = raw
    .filter((entry) => entry && typeof entry.status === 'string')
    .map((entry, i) => ({ ...entry, i, ms: new Date(entry.at).getTime() || 0 }))
    .sort((a, b) => a.ms - b.ms || a.i - b.i)
  if (history.length === 0 && complaint.createdAt) history.push({ status: 'New', at: complaint.createdAt, i: 0 })
  const showPending = shownStatus !== complaint.status

  return (
    <Section title={t('drawer.timeline')}>
      <ol className="grid">
        {history.map((entry, index) => {
          const last = index === history.length - 1 && !showPending
          const reopened = entry.status === 'In Progress' && history.slice(0, index).some((h) => h.status === 'Resolved')
          return (
            <li key={`${entry.status}-${entry.i}`} className="relative grid grid-cols-[1rem_1fr] gap-3 pb-4 last:pb-0">
              {!last || showPending ? (
                <span className="absolute top-4 bottom-0 left-[7px] w-px bg-border" aria-hidden="true" />
              ) : null}
              <span
                className={cn('mt-1 size-[15px] rounded-full border-4 border-card', DOT_TONE[statusTone(entry.status)])}
                aria-hidden="true"
              />
              <div className="grid gap-0.5">
                <p className="text-sm font-medium">
                  {reopened ? t('drawer.reopened') : statusLabel(t, entry.status)}
                  {last ? <span className="sr-only"> ({t('drawer.currentStatus')})</span> : null}
                </p>
                {entry.at ? (
                  <time dateTime={entry.at} className="text-xs text-muted-foreground">
                    {formatDateTime(entry.at, lng)}
                  </time>
                ) : null}
              </div>
            </li>
          )
        })}
        {showPending ? (
          <li className="relative grid grid-cols-[1rem_1fr] gap-3">
            <span
              className={cn('mt-1 size-[15px] rounded-full border-4 border-card opacity-60', DOT_TONE[statusTone(shownStatus)])}
              aria-hidden="true"
            />
            <div className="grid gap-0.5">
              <p className="text-sm font-medium">{statusLabel(t, shownStatus)}</p>
              <p className="text-xs text-muted-foreground">{pending ? t('drawer.timelinePending') : t('table.saving')}</p>
            </div>
          </li>
        ) : null}
      </ol>
    </Section>
  )
}

function DrawerSkeleton() {
  return (
    <div className="grid gap-5 p-4" aria-hidden="true">
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid gap-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>
      <div className="grid gap-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </div>
  )
}

function DrawerBody({ complaint, shownStatus, pending, saving, onChange, onUndo }) {
  const { t, i18n } = useTranslation('official')
  const lng = i18n.language
  const coords = complaint.coordinates
  const hasCoords = coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng))
  const photoUrl = safePhotoUrl(complaint.photo?.url)

  return (
    <div className="grid content-start gap-6 p-4 sm:p-5">
      <StatusControl
        complaint={complaint}
        shownStatus={shownStatus}
        pending={pending}
        saving={saving}
        onChange={onChange}
        onUndo={onUndo}
      />

      <Section title={t('drawer.description')}>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{complaint.description}</p>
      </Section>

      {photoUrl ? (
        <Section title={t('drawer.photo')}>
          <a
            href={photoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group grid gap-1.5 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <img
              src={photoUrl}
              alt={t('drawer.photoAlt', { ticketId: complaint.ticketId })}
              loading="lazy"
              className="h-44 w-full rounded-xl border object-cover"
            />
            <span className="inline-flex items-center gap-1 text-sm text-primary-text underline-offset-4 group-hover:underline">
              <Image className="size-4" aria-hidden="true" />
              {t('drawer.openPhoto')}
              <span className="sr-only"> ({t('drawer.newTab')})</span>
            </span>
          </a>
        </Section>
      ) : null}

      <Section title={t('drawer.details')}>
        <dl className="divide-y">
          <DetailRow label={t('drawer.category')}>{categoryLabel(t, complaint.category)}</DetailRow>
          <DetailRow label={t('drawer.department')}>{departmentLabel(t, complaint.department) || '—'}</DetailRow>
          <DetailRow label={t('drawer.urgency')}>
            <Badge variant={urgencyTone(complaint.urgency)}>{urgencyLabel(t, complaint.urgency)}</Badge>
          </DetailRow>
          <DetailRow label={t('drawer.filed')}>
            <time dateTime={complaint.createdAt}>{formatDateTime(complaint.createdAt, lng)}</time>
          </DetailRow>
          {complaint.updatedAt ? (
            <DetailRow label={t('drawer.updated')}>
              <time dateTime={complaint.updatedAt} title={formatDateTime(complaint.updatedAt, lng)}>
                {formatRelative(complaint.updatedAt, lng)}
              </time>
            </DetailRow>
          ) : null}
          {isHttpUrl(complaint.photoUrl) ? (
            <DetailRow label={t('drawer.photo')}>
              <a
                href={complaint.photoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary-text underline-offset-4 hover:underline"
              >
                <Image className="size-4" aria-hidden="true" />
                {t('drawer.openPhoto')}
                <span className="sr-only"> ({t('drawer.newTab')})</span>
              </a>
            </DetailRow>
          ) : null}
        </dl>
      </Section>

      <Section title={t('drawer.location')}>
        <div className="grid gap-2 rounded-xl border p-3 text-sm">
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{complaint.location || t('drawer.noLocation')}</span>
          </p>
          {complaint.locationSource ? (
            <p className="text-xs text-muted-foreground">
              {t('drawer.locatedBy', { source: t(`drawer.source.${complaint.locationSource}`, { defaultValue: complaint.locationSource }) })}
            </p>
          ) : null}
          {hasCoords ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-muted-foreground">
                {Number(coords.lat).toFixed(5)}, {Number(coords.lng).toFixed(5)}
              </span>
              <Button asChild variant="outline" size="sm">
                <a href={osmUrl(coords)} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  {t('drawer.openMap')}
                  <span className="sr-only"> ({t('drawer.newTab')})</span>
                </a>
              </Button>
            </div>
          ) : null}
        </div>
      </Section>

      <TriageCard complaint={complaint} />

      <Timeline complaint={complaint} shownStatus={shownStatus} pending={pending} />
    </div>
  )
}

/**
 * Right-hand drawer for one complaint, driven by ?open=TICKET (full width and
 * height on phones). Opens instantly from the table row while the full copy loads.
 */
export function ComplaintDrawer({ openId, detail, fallback, statusOf, pendingId, savingIds, onChange, onUndo, onClose }) {
  const { t } = useTranslation('official')
  const ticketId = openId ?? detail.id
  const complaint = detail.data ?? (fallback?.ticketId === ticketId ? fallback : null)
  const shownStatus = statusOf(complaint)
  const pending = Boolean(complaint) && pendingId === complaint.ticketId
  const saving = Boolean(complaint) && savingIds.has(complaint.ticketId)
  const notFound = !complaint && detail.error?.status === 404

  const copyLink = async () => {
    const url = `${window.location.origin}/admin/complaints?open=${encodeURIComponent(ticketId)}`
    try {
      await navigator.clipboard.writeText(url)
      notify.success(t('toast.linkCopied', { ns: 'common' }))
    } catch {
      notify.error(t('toast.copyFailed', { ns: 'common' }))
    }
  }

  let body
  if (complaint) {
    body = (
      <DrawerBody
        complaint={complaint}
        shownStatus={shownStatus}
        pending={pending}
        saving={saving}
        onChange={onChange}
        onUndo={onUndo}
      />
    )
  } else if (notFound) {
    body = (
      <EmptyState
        icon={SearchX}
        title={t('drawer.notFound', { ticketId })}
        description={t('drawer.notFoundBody')}
        action={
          <Button type="button" variant="outline" onClick={onClose}>
            {t('actions.close', { ns: 'common' })}
          </Button>
        }
        className="m-4"
      />
    )
  } else if (detail.error) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t('drawer.loadFailed')}
        description={errorMessage(detail.error)}
        action={
          <Button type="button" variant="outline" onClick={() => detail.reload()}>
            {t('actions.retry', { ns: 'common' })}
          </Button>
        }
        className="m-4"
      />
    )
  } else {
    body = <DrawerSkeleton />
  }

  return (
    <Sheet
      open={Boolean(openId)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg" aria-busy={!complaint && !detail.error}>
        <SheetHeader className="gap-2 border-b p-4 pr-14 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-mono text-base">{ticketId}</SheetTitle>
            {complaint ? (
              <>
                <Badge variant={statusTone(shownStatus)}>{statusLabel(t, shownStatus)}</Badge>
                <Badge variant={urgencyTone(complaint.urgency)}>{urgencyLabel(t, complaint.urgency)}</Badge>
              </>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-2">
            <SheetDescription className="truncate">
              {complaint
                ? [categoryLabel(t, complaint.category), departmentLabel(t, complaint.department)].filter(Boolean).join(' · ')
                : t('drawer.loading')}
            </SheetDescription>
            {ticketId ? (
              <Button type="button" variant="ghost" size="sm" onClick={copyLink} className="shrink-0">
                <Copy aria-hidden="true" />
                {t('drawer.copyLink')}
              </Button>
            ) : null}
          </div>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
      </SheetContent>
    </Sheet>
  )
}
