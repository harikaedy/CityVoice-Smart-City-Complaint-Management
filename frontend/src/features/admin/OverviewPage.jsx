import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/page'
import { ChartCard } from './charts/ChartCard.jsx'
import { CategoryBars, StatusDonut } from './charts/lazy-charts.js'
import { ComplaintWorkspace } from './ComplaintWorkspace.jsx'
import { KpiRow } from './KpiRow.jsx'
import { ShowQrButton } from './qr/ShowQrButton.jsx'
import { useStats } from './use-admin-data.js'
import { useWorkspaceParams } from './use-workspace-params.js'

const hasAny = (counts) => Object.values(counts ?? {}).some((n) => Number(n) > 0)

/** /admin — KPIs, charts, and the complaints table with its drawer (spec §6.2). */
export default function OverviewPage() {
  const { t } = useTranslation('official')
  const params = useWorkspaceParams()
  const stats = useStats()

  const chartState = (counts) => {
    if (!stats.data) return stats.loading ? 'loading' : 'error'
    return hasAny(counts) ? 'ready' : 'empty'
  }

  return (
    <div className="grid gap-6">
      <PageHeader title={t('overview.title')} description={t('overview.description')} actions={<ShowQrButton />} />

      <KpiRow stats={stats.data} loading={stats.loading} error={stats.error} onRetry={stats.reload} />

      <div className="grid gap-4 lg:grid-cols-5">
        <ChartCard
          title={t('charts.byCategory')}
          description={t('charts.selectToFilter')}
          state={chartState(stats.data?.byCategory)}
          error={stats.error}
          onRetry={stats.reload}
          skeletonClassName="h-72"
          className="lg:col-span-3"
        >
          <CategoryBars
            counts={stats.data?.byCategory}
            active={params.filters.category}
            onSelect={(category) => params.toggleFilter('category', category)}
          />
        </ChartCard>
        <ChartCard
          title={t('charts.byStatus')}
          description={t('charts.selectToFilter')}
          state={chartState(stats.data?.byStatus)}
          error={stats.error}
          onRetry={stats.reload}
          skeletonClassName="h-72"
          className="lg:col-span-2"
        >
          <StatusDonut
            counts={stats.data?.byStatus}
            active={params.filters.status}
            onSelect={(status) => params.toggleFilter('status', status)}
          />
        </ChartCard>
      </div>

      <ComplaintWorkspace params={params} onRefresh={stats.reload} />
    </div>
  )
}
