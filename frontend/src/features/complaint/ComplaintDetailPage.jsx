import { Suspense, useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowLeft, CalendarDays, ExternalLink, MapPin, SearchX, Sparkles } from 'lucide-react'
import { getComplaint } from '@/api/client.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState, PageHeader } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { formatDateTime, formatRelative } from '@/lib/format.js'
import { statusLabel, statusTone } from '@/lib/labels.js'
import { normalizeTicketId } from '@/lib/ticket.js'
import { CopyButton } from '@/features/report/CopyButton.jsx'
import { safePhotoUrl } from '@/features/report/photo-utils.js'
import { TriageSummary } from '@/features/report/TriageSummary.jsx'
import { ShareMenu } from './ShareMenu.jsx'
import { StatusTimeline } from './StatusTimeline.jsx'
import { useResource } from './use-resource.js'

const MiniMap = lazyWithRetry(() => import('@/features/location/MiniMap.jsx'))
const SignInCard = lazyWithRetry(() =>
  import('@/components/auth/SignInCard.jsx').then((m) => ({ default: m.SignInCard })),
)

// While AI triage is pending, quietly re-check this often (spec §7.2).
const TRIAGE_POLL_MS = 15000

function isSafeHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function Section({ title, children, className }) {
  return (
    <section className={`grid content-start gap-3 rounded-xl border bg-card p-4 shadow-card sm:p-5 ${className ?? ''}`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function DetailSkeleton() {
  return (
    <div className="grid gap-6" aria-hidden="true">
      <div className="grid gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-40" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  )
}

/** Quiet 15 s re-check while triage is pending; paused while the tab is hidden. */
function usePendingPoll(active, reload) {
  useEffect(() => {
    if (!active) return undefined
    const tick = () => {
      if (document.visibilityState !== 'hidden') reload({ quiet: true })
    }
    const timer = setInterval(tick, TRIAGE_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload({ quiet: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, reload])
}

function ComplaintDetail({ ticketId, userId }) {
  const { t, i18n } = useTranslation('citizen')
  const complaint = useResource(`complaint:${userId}:${ticketId}`, () => getComplaint(ticketId))
  const data = complaint.data
  const pending = Boolean(data?.triage?.pending)
  const photoUrl = safePhotoUrl(data?.photo?.url)
  usePendingPoll(complaint.status === 'success' && pending, complaint.reload)

  if (complaint.status === 'loading' || complaint.status === 'idle') {
    return (
      <>
        <span className="sr-only" role="status">
          {t('actions.loading', { ns: 'common' })}
        </span>
        <DetailSkeleton />
      </>
    )
  }

  if (complaint.status === 'error') {
    const notFound = complaint.error?.status === 404
    return (
      <div className="grid gap-6">
        <PageHeader eyebrow={t('detail.eyebrow')} title={<span className="font-mono">{ticketId}</span>} />
        {notFound ? (
          <EmptyState
            icon={SearchX}
            title={t('detail.notFound.title')}
            description={t('detail.notFound.body')}
            action={
              <Button asChild variant="primary">
                <Link to="/mine">{t('detail.backToMine')}</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={AlertCircle}
            title={t('detail.error')}
            description={errorMessage(complaint.error)}
            action={
              <Button type="button" variant="soft" onClick={() => complaint.reload()}>
                {t('actions.retry', { ns: 'common' })}
              </Button>
            }
          />
        )}
      </div>
    )
  }

  const lng = i18n.language

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow={t('detail.eyebrow')}
        title={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono">{data.ticketId}</span>
            <Badge variant={statusTone(data.status)} className="text-sm">
              {statusLabel(t, data.status)}
            </Badge>
          </span>
        }
        description={
          data.createdAt
            ? t('detail.filed', {
                relative: formatRelative(data.createdAt, lng),
                date: formatDateTime(data.createdAt, lng),
              })
            : undefined
        }
        actions={
          <>
            <CopyButton text={data.ticketId} label={t('success.copyTicket', { ticketId: data.ticketId })} />
            <ShareMenu ticketId={data.ticketId} />
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid gap-4">
          <Section title={t('detail.progress')}>
            <StatusTimeline complaint={data} />
          </Section>

          <Section title={t('detail.triage')}>
            <TriageSummary
              category={data.category}
              department={data.department}
              urgency={data.urgency}
              provider={data.triage?.provider}
              pending={pending || data.triage?.source === 'fallback'}
              summary={data.aiSummary}
            />
            {pending && (
              <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
                <Sparkles className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                {t('detail.pendingHint')}
              </p>
            )}
          </Section>
        </div>

        <Section title={t('detail.details')}>
          {data.description && (
            <blockquote className="border-l-2 border-primary/40 pl-3 text-sm whitespace-pre-line text-foreground/90">
              {data.description}
            </blockquote>
          )}
          {photoUrl && (
            <div className="grid gap-1.5">
              <span className="text-xs text-muted-foreground">{t('detail.photo')}</span>
              <a
                href={photoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group grid gap-1.5 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <img
                  src={photoUrl}
                  alt={t('detail.photoAlt', { ticketId: data.ticketId })}
                  loading="lazy"
                  className="h-48 w-full rounded-xl border object-cover"
                />
                <span className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary-text underline-offset-4 group-hover:underline sm:min-h-6">
                  {t('detail.viewPhoto')}
                  <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </a>
            </div>
          )}
          <dl className="grid gap-3 text-sm">
            <div className="grid gap-0.5">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <MapPin className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                {t('detail.location')}
              </dt>
              <dd>{data.location || t('detail.none')}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                {t('detail.updated')}
              </dt>
              <dd>
                {data.updatedAt ? (
                  <time dateTime={data.updatedAt}>{formatDateTime(data.updatedAt, lng)}</time>
                ) : (
                  t('detail.none')
                )}
              </dd>
            </div>
            {data.photoUrl && isSafeHttpUrl(data.photoUrl) && (
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">{t('detail.photo')}</dt>
                <dd>
                  <a
                    href={data.photoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 font-medium text-primary-text underline-offset-4 hover:underline sm:min-h-6"
                  >
                    {t('detail.viewPhoto')}
                    <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                </dd>
              </div>
            )}
          </dl>
          {data.coordinates && (
            <Suspense fallback={<Skeleton className="h-48 rounded-xl sm:h-56" />}>
              <MiniMap coordinates={data.coordinates} />
            </Suspense>
          )}
        </Section>
      </div>
    </div>
  )
}

/** /mine/:ticketId — the complaint detail view (spec §7.2). */
export default function ComplaintDetailPage() {
  const { t } = useTranslation('citizen')
  const { ticketId: rawId = '' } = useParams()
  const ticketId = normalizeTicketId(rawId) ?? rawId.trim()
  const { user, status } = useAuth()

  return (
    <div className="grid gap-4">
      <Link
        to="/mine"
        className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground sm:min-h-8"
      >
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
        {t('detail.backToMine')}
      </Link>
      {status === 'loading' ? (
        <DetailSkeleton />
      ) : user ? (
        <ComplaintDetail ticketId={ticketId} userId={user.id} />
      ) : (
        <>
          <PageHeader eyebrow={t('detail.eyebrow')} title={<span className="font-mono">{ticketId}</span>} />
          <Suspense fallback={<div className="shimmer mx-auto h-56 w-full max-w-md rounded-xl" aria-hidden="true" />}>
            <SignInCard title={t('detail.signIn.title')} body={t('detail.signIn.body')} />
          </Suspense>
        </>
      )}
    </div>
  )
}
