import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CircleCheck, Inbox, Loader } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { formatNumber } from '@/lib/format.js'
import { cn } from '@/lib/utils'
import { useCountUp } from './use-count-up.js'

const TONES = {
  primary: 'bg-primary-soft text-primary-text',
  critical: 'bg-critical-bg text-critical-text',
  warning: 'bg-warning-bg text-warning-text',
  success: 'bg-success-bg text-success-text',
}

function KpiCard({ to, label, value, format, hint, icon: Icon, tone }) {
  const { i18n } = useTranslation('official')
  const animated = useCountUp(value)
  const display = format(Math.round(animated), i18n.language)
  const final = format(value, i18n.language)

  return (
    <Link
      to={to}
      className="group grid gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-card transition-colors duration-150 hover:border-primary/40 focus-visible:border-ring sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className={cn('grid size-8 place-items-center rounded-lg', TONES[tone])} aria-hidden="true">
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
      </div>
      <p className="font-mono text-3xl font-semibold tracking-tight tabular-nums" data-numeric>
        <span aria-hidden="true">{display}</span>
        <span className="sr-only">{final}</span>
      </p>
      <p className="text-xs text-muted-foreground group-hover:text-foreground">{hint}</p>
    </Link>
  )
}

function KpiSkeleton() {
  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-card sm:p-5" aria-hidden="true">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="size-8 rounded-lg" />
      </div>
      <Skeleton className="h-9 w-20" />
      <Skeleton className="h-3 w-28" />
    </div>
  )
}

/** Total · Critical & open · In progress · Resolved % (from GET /stats). */
export function KpiRow({ stats, loading, error, onRetry }) {
  const { t } = useTranslation('official')

  if (!stats && loading) {
    return (
      <section aria-label={t('kpi.label')} aria-busy="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {[0, 1, 2, 3].map((n) => (
          <KpiSkeleton key={n} />
        ))}
      </section>
    )
  }

  if (!stats) {
    return (
      <section
        aria-label={t('kpi.label')}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-card"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-critical-bg text-critical-text" aria-hidden="true">
            <AlertTriangle className="size-4" strokeWidth={1.75} />
          </span>
          <div>
            <p className="text-sm font-semibold">{t('kpi.loadFailed')}</p>
            {error ? <p className="text-sm text-muted-foreground">{errorMessage(error)}</p> : null}
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t('actions.retry', { ns: 'common' })}
        </Button>
      </section>
    )
  }

  const total = Number(stats.total) || 0
  const byStatus = stats.byStatus ?? {}
  const inProgress = Number(byStatus['In Progress']) || 0
  const resolved = Number(byStatus.Resolved) || 0
  const criticalOpen = Number(stats.criticalOpen) || 0
  const resolvedPct = total > 0 ? Math.round((resolved / total) * 100) : 0

  const asNumber = (value, lng) => formatNumber(value, lng)
  const asPercent = (value, lng) => formatNumber(value / 100, lng, { style: 'percent', maximumFractionDigits: 0 })

  return (
    <section aria-label={t('kpi.label')} className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <KpiCard
        to="/admin/complaints"
        label={t('kpi.total')}
        value={total}
        format={asNumber}
        hint={t('kpi.totalHint')}
        icon={Inbox}
        tone="primary"
      />
      <KpiCard
        to="/admin/complaints?urgency=Critical"
        label={t('kpi.criticalOpen')}
        value={criticalOpen}
        format={asNumber}
        hint={t('kpi.criticalHint')}
        icon={AlertTriangle}
        tone="critical"
      />
      <KpiCard
        to={`/admin/complaints?status=${encodeURIComponent('In Progress')}`}
        label={t('kpi.inProgress')}
        value={inProgress}
        format={asNumber}
        hint={t('kpi.inProgressHint')}
        icon={Loader}
        tone="warning"
      />
      <KpiCard
        to="/admin/complaints?status=Resolved"
        label={t('kpi.resolved')}
        value={resolvedPct}
        format={asPercent}
        hint={t('kpi.resolvedHint', { count: resolved })}
        icon={CircleCheck}
        tone="success"
      />
    </section>
  )
}
