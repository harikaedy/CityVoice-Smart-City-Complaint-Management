import { useTranslation } from 'react-i18next'
import { CheckCircle2, Inbox, Zap } from 'lucide-react'
import { getPublicStats } from '@/api/client.js'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/format.js'
import { useResource } from '@/features/complaint/use-resource.js'

function StatTile({ icon: Icon, label, value, loading }) {
  return (
    <div className="grid gap-1 rounded-xl border bg-card p-4 shadow-card">
      <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5 text-primary-text" strokeWidth={1.75} aria-hidden="true" />
        {label}
      </dt>
      <dd className="font-mono text-2xl font-semibold tracking-tight" data-numeric="">
        {loading ? <Skeleton className="mt-1 h-7 w-16" /> : value}
      </dd>
    </div>
  )
}

/** Live city stats for signed-out visitors (spec §6.1). Hidden if they fail to load. */
export default function CityStats() {
  const { t, i18n } = useTranslation('citizen')
  const stats = useResource('public-stats', getPublicStats)
  if (stats.status === 'error') return null
  const loading = stats.status !== 'success'
  const data = stats.data ?? {}
  const lng = i18n.language

  const avg = data.avgTriageSeconds
  const avgText =
    typeof avg !== 'number'
      ? t('home.stats.none')
      : avg < 60
        ? t('home.stats.seconds', { value: formatNumber(avg, lng, { maximumFractionDigits: 1 }) })
        : t('home.stats.minutes', { value: formatNumber(avg / 60, lng, { maximumFractionDigits: 1 }) })

  return (
    <section aria-labelledby="city-stats-title" className="grid gap-3">
      <h2 id="city-stats-title" className="sr-only">
        {t('home.stats.title')}
      </h2>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3" aria-busy={loading}>
        <StatTile
          icon={Inbox}
          label={t('home.stats.total')}
          loading={loading}
          value={formatNumber(data.total ?? 0, lng)}
        />
        <StatTile
          icon={CheckCircle2}
          label={t('home.stats.resolved')}
          loading={loading}
          value={t('home.stats.percent', {
            value: formatNumber(data.resolvedPercent ?? 0, lng, { maximumFractionDigits: 0 }),
          })}
        />
        <StatTile icon={Zap} label={t('home.stats.avgTriage')} loading={loading} value={avgText} />
      </dl>
    </section>
  )
}

