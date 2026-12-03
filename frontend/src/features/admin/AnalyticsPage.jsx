import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Info, RefreshCw } from 'lucide-react'
import { listComplaints } from '@/api/client.js'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page'
import { formatNumber, formatRelative } from '@/lib/format.js'
import { cn } from '@/lib/utils'
import { ChartCard } from './charts/ChartCard.jsx'
import { CategoryBars, StatusDonut, TrendArea, UrgencyBars } from './charts/lazy-charts.js'

const SAMPLE_SIZE = 100 // the backend's page-size cap
const TREND_DAYS = 14

const pad = (n) => String(n).padStart(2, '0')
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

function countBy(items, field) {
  const counts = {}
  for (const item of items) {
    const key = item?.[field]
    if (key) counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

/** Complaints filed per local day over the last 14 days (today included), oldest first. */
function trendOf(items) {
  const today = new Date()
  const days = []
  for (let offset = TREND_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
    days.push({ day: dayKey(date), count: 0 })
  }
  const index = new Map(days.map((d, i) => [d.day, i]))
  for (const item of items) {
    const created = new Date(item?.createdAt)
    if (Number.isNaN(created.getTime())) continue
    const i = index.get(dayKey(created))
    if (i !== undefined) days[i].count += 1
  }
  return days
}

/** GET /complaints?limit=100&sort=newest, with a stale-response guard. */
function useLatestSample() {
  const [state, setState] = useState({ items: null, total: 0, error: null, loading: true, updatedAt: null })
  const seq = useRef(0)

  const reload = useCallback(async () => {
    const id = ++seq.current
    setState((prev) => ({ ...prev, loading: true }))
    try {
      const data = await listComplaints({ limit: SAMPLE_SIZE, sort: 'newest' })
      if (id !== seq.current) return
      setState({
        items: Array.isArray(data?.items) ? data.items : [],
        total: Number(data?.total) || 0,
        error: null,
        loading: false,
        updatedAt: Date.now(),
      })
    } catch (error) {
      if (id !== seq.current) return
      setState((prev) => ({ ...prev, error, loading: false }))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  return { ...state, reload }
}

/** /admin/analytics — bigger charts computed client-side from the latest 100 complaints. */
export default function AnalyticsPage() {
  const { t, i18n } = useTranslation('official')
  const lng = i18n.language
  const navigate = useNavigate()
  const sample = useLatestSample()
  const items = sample.items

  const derived = useMemo(() => {
    if (!items) return null
    return {
      byCategory: countBy(items, 'category'),
      byStatus: countBy(items, 'status'),
      byUrgency: countBy(items, 'urgency'),
      trend: trendOf(items),
    }
  }, [items])

  const state = !items ? (sample.loading ? 'loading' : 'error') : items.length === 0 ? 'empty' : 'ready'
  const drillDown = (key) => (value) => navigate(`/admin/complaints?${key}=${encodeURIComponent(value)}`)
  const count = items?.length ?? 0
  const emptyAction = (
    <Button asChild variant="soft" size="sm">
      <Link to="/admin">{t('analytics.emptyAction')}</Link>
    </Button>
  )

  const common = { state, error: sample.error, onRetry: sample.reload, emptyAction }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t('analytics.title')}
        description={t('analytics.description')}
        actions={
          <Button type="button" variant="outline" onClick={() => sample.reload()} disabled={sample.loading}>
            <RefreshCw className={cn(sample.loading && 'animate-spin')} aria-hidden="true" />
            {t('table.refresh')}
          </Button>
        }
      />

      <p role="note" className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
        <Info className="size-4 shrink-0 text-primary-text" strokeWidth={1.75} aria-hidden="true" />
        <span>
          {items
            ? t('analytics.sampleNote', {
                count,
                shown: formatNumber(count, lng),
                total: formatNumber(sample.total, lng),
              })
            : t('analytics.sampleNoteLoading', { count: SAMPLE_SIZE })}
        </span>
        {sample.updatedAt ? (
          <span className="text-xs">· {t('table.updated', { time: formatRelative(sample.updatedAt, lng) })}</span>
        ) : null}
      </p>

      <ChartCard
        title={t('analytics.trendTitle')}
        description={t('analytics.trendDescription', { count: TREND_DAYS })}
        skeletonClassName="h-64 sm:h-72"
        {...common}
      >
        <TrendArea points={derived?.trend ?? []} />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t('charts.byCategory')}
          description={t('analytics.drillDown')}
          skeletonClassName="h-96"
          className="lg:row-span-2"
          {...common}
        >
          <CategoryBars counts={derived?.byCategory} onSelect={drillDown('category')} tall />
        </ChartCard>
        <ChartCard title={t('charts.byStatus')} description={t('analytics.drillDown')} skeletonClassName="h-72" {...common}>
          <StatusDonut counts={derived?.byStatus} onSelect={drillDown('status')} />
        </ChartCard>
        <ChartCard title={t('charts.byUrgency')} description={t('analytics.drillDown')} skeletonClassName="h-72" {...common}>
          <UrgencyBars counts={derived?.byUrgency} onSelect={drillDown('urgency')} />
        </ChartCard>
      </div>
    </div>
  )
}
