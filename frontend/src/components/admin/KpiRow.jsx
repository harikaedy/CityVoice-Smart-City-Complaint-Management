import { percent } from './format.js'
import './admin.css'
import './KpiRow.css'

function KpiCard({ label, value, hint, tone = 'default', loading }) {
  return (
    <article className={`adm-kpi adm-kpi--${tone}`} aria-busy={loading || undefined}>
      <h2 className="adm-kpi__label">{label}</h2>
      {loading ? (
        <>
          <span className="adm-skeleton adm-kpi__value-skeleton" />
          <span className="adm-skeleton adm-kpi__hint-skeleton" />
        </>
      ) : (
        <>
          <p className="adm-kpi__value">{value}</p>
          <p className="adm-kpi__hint">{hint}</p>
        </>
      )}
    </article>
  )
}

export function KpiRow({ stats, loading, error }) {
  const total = Number(stats?.total) || 0
  const critical = Number(stats?.criticalOpen) || 0
  const inProgress = Number(stats?.byStatus?.['In Progress']) || 0
  const resolved = Number(stats?.byStatus?.Resolved) || 0
  const unavailable = !stats && !loading
  const show = (n) => (unavailable ? '—' : n.toLocaleString())

  return (
    <section className="adm-kpis" aria-label="Key figures">
      <KpiCard
        label="Total complaints"
        value={show(total)}
        hint={unavailable ? 'Stats unavailable' : 'All complaints received'}
        loading={loading}
      />
      <KpiCard
        label="Critical & open"
        tone="critical"
        value={show(critical)}
        hint={unavailable ? 'Stats unavailable' : critical === 0 ? 'Nothing urgent waiting' : 'Need attention now'}
        loading={loading}
      />
      <KpiCard
        label="In progress"
        tone="progress"
        value={show(inProgress)}
        hint={unavailable ? 'Stats unavailable' : `${percent(inProgress, total)}% of all complaints`}
        loading={loading}
      />
      <KpiCard
        label="Resolved"
        tone="resolved"
        value={show(resolved)}
        hint={unavailable ? 'Stats unavailable' : `${percent(resolved, total)}% resolution rate`}
        loading={loading}
      />
      {unavailable && error ? (
        <p className="adm-kpis__error" role="status">
          Couldn&apos;t load stats: {error}
        </p>
      ) : null}
    </section>
  )
}
