import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Building2, CalendarDays, FilePlus2, Link2Off, MapPin, Tag } from 'lucide-react'
import { getSharedComplaint } from '@/api/client.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState, PageHeader } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { formatDate } from '@/lib/format.js'
import { categoryLabel, departmentLabel, statusLabel, statusTone } from '@/lib/labels.js'
import { StatusTimeline } from '@/features/complaint/StatusTimeline.jsx'
import { useResource } from '@/features/complaint/use-resource.js'
import { UrgencyBadge } from '@/features/report/TriageSummary.jsx'

function Fact({ icon: Icon, label, children }) {
  return (
    <div className="grid gap-0.5">
      <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

/**
 * /s/:token — public read-only view (spec §7.2, decision 27). Shows exactly:
 * ticket, category, department, urgency, status, timeline, area name, filed
 * date. Never a description, summary, owner, photo, coordinates or map.
 */
export default function SharePage() {
  const { t, i18n } = useTranslation('citizen')
  const { token = '' } = useParams()
  const shared = useResource(`share:${token}`, () => getSharedComplaint(token))

  if (shared.status === 'loading' || shared.status === 'idle') {
    return (
      <div className="mx-auto grid w-full max-w-2xl gap-6" aria-busy="true">
        <span className="sr-only" role="status">
          {t('actions.loading', { ns: 'common' })}
        </span>
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-48" />
        </div>
        <Skeleton className="h-36 rounded-xl" aria-hidden="true" />
        <Skeleton className="h-56 rounded-xl" aria-hidden="true" />
      </div>
    )
  }

  if (shared.status === 'error') {
    const gone = shared.error?.status === 404
    return (
      <div className="mx-auto grid w-full max-w-2xl gap-6">
        <PageHeader title={gone ? t('shared.gone.title') : t('shared.error')} />
        {gone ? (
          <EmptyState
            icon={Link2Off}
            title={t('shared.gone.title')}
            description={t('shared.gone.body')}
            action={
              <Button asChild variant="primary">
                <Link to="/">{t('shared.gone.action')}</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={AlertCircle}
            title={t('shared.error')}
            description={errorMessage(shared.error)}
            action={
              <Button type="button" variant="soft" onClick={() => shared.reload()}>
                {t('actions.retry', { ns: 'common' })}
              </Button>
            }
          />
        )}
      </div>
    )
  }

  const data = shared.data
  const lng = i18n.language

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader
        eyebrow={t('shared.eyebrow')}
        title={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono">{data.ticketId}</span>
            <Badge variant={statusTone(data.status)} className="text-sm">
              {statusLabel(t, data.status)}
            </Badge>
          </span>
        }
        description={t('shared.lead')}
      />

      <section aria-label={t('shared.facts')} className="rounded-xl border bg-card p-4 shadow-card sm:p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Fact icon={Tag} label={t('triage.category')}>
            {categoryLabel(t, data.category) || t('detail.none')}
          </Fact>
          <Fact icon={Building2} label={t('triage.department')}>
            {departmentLabel(t, data.department) || t('detail.none')}
          </Fact>
          <Fact icon={AlertCircle} label={t('shared.urgency')}>
            {data.urgency ? <UrgencyBadge urgency={data.urgency} /> : t('detail.none')}
          </Fact>
          <Fact icon={MapPin} label={t('shared.area')}>
            {data.areaName || t('detail.none')}
          </Fact>
          <Fact icon={CalendarDays} label={t('shared.filed')}>
            {data.createdAt ? <time dateTime={data.createdAt}>{formatDate(data.createdAt, lng)}</time> : t('detail.none')}
          </Fact>
        </dl>
      </section>

      <section aria-labelledby="shared-progress" className="grid gap-3 rounded-xl border bg-card p-4 shadow-card sm:p-5">
        <h2 id="shared-progress" className="text-sm font-semibold">
          {t('detail.progress')}
        </h2>
        <StatusTimeline complaint={data} />
      </section>

      <div className="grid justify-items-center gap-2 rounded-xl border border-dashed p-5 text-center">
        <p className="text-sm text-muted-foreground">{t('shared.cta')}</p>
        <Button asChild variant="primary">
          <Link to="/report">
            <FilePlus2 aria-hidden="true" />
            {t('shared.ctaAction')}
          </Link>
        </Button>
      </div>
    </div>
  )
}
