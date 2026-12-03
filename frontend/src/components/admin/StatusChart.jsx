import { useMemo } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { STATUSES } from '../../api/constants.js'
import { StatusDot } from './Badges.jsx'
import { CHART_COLORS, STATUS_COLORS } from './chartColors.js'
import { percent } from './format.js'
import './admin.css'
import './Charts.css'

function StatusTooltip({ active, payload, total }) {
  if (!active || !payload?.length) return null
  const { name, value } = payload[0].payload
  return (
    <div className="adm-chart-tooltip">
      <p className="adm-chart-tooltip__title">{name}</p>
      <p className="adm-chart-tooltip__value">
        {value} complaint{value === 1 ? '' : 's'} · {percent(value, total)}%
      </p>
    </div>
  )
}

/** Donut of complaints by status. Clicking a slice toggles the status filter. */
export function StatusChart({ byStatus, loading, error, activeStatus, onSelectStatus }) {
  const dataKey = JSON.stringify(byStatus ?? {})
  const data = useMemo(() => {
    const counts = JSON.parse(dataKey)
    return STATUSES.map((name) => ({ name, value: Number(counts[name]) || 0 }))
  }, [dataKey])
  const total = data.reduce((sum, d) => sum + d.value, 0)
  const visible = data.filter((d) => d.value > 0)

  let body
  if (loading) {
    body = (
      <div className="adm-donut-skeleton" aria-hidden="true">
        <span className="adm-donut-skeleton__ring" />
      </div>
    )
  } else if (error && total === 0) {
    body = (
      <div className="adm-state adm-state--error">
        <p className="adm-state__title">Chart unavailable</p>
        <p className="adm-state__text">{error}</p>
      </div>
    )
  } else if (total === 0) {
    body = (
      <div className="adm-state">
        <p className="adm-state__title">No complaints yet</p>
        <p className="adm-state__text">Status breakdown will appear here.</p>
      </div>
    )
  } else {
    body = (
      <div className="adm-donut">
        <div className="adm-donut__chart">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={visible}
                dataKey="value"
                nameKey="name"
                innerRadius="62%"
                outerRadius="88%"
                paddingAngle={visible.length > 1 ? 2 : 0}
                stroke={CHART_COLORS.surface}
                strokeWidth={2}
                cursor="pointer"
                onClick={(entry) => {
                  const name = entry?.payload?.name
                  if (name && onSelectStatus) onSelectStatus(name)
                }}
              >
                {visible.map((d) => (
                  <Cell
                    key={d.name}
                    fill={STATUS_COLORS[d.name] ?? CHART_COLORS.textMuted}
                    fillOpacity={activeStatus && activeStatus !== d.name ? 0.35 : 1}
                  />
                ))}
              </Pie>
              <Tooltip content={<StatusTooltip total={total} />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="adm-donut__center" aria-hidden="true">
            <span className="adm-donut__total">{total}</span>
            <span className="adm-donut__caption">total</span>
          </div>
        </div>
        <ul className="adm-donut__legend" aria-label="Complaints by status">
          {data.map((d) => (
            <li
              key={d.name}
              className={`adm-donut__legend-item${activeStatus === d.name ? ' is-active' : ''}`}
            >
              <StatusDot status={d.name} />
              <span className="adm-donut__legend-name">{d.name}</span>
              <span className="adm-donut__legend-value">
                {d.value} <span className="adm-donut__legend-pct">({percent(d.value, total)}%)</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <section className="adm-card adm-chart-card" aria-labelledby="adm-status-chart-title">
      <div className="adm-card__head">
        <h2 className="adm-card__title" id="adm-status-chart-title">
          Complaints by status
        </h2>
        {total > 0 && !loading ? <p className="adm-card__hint">Click a slice to filter</p> : null}
      </div>
      {body}
    </section>
  )
}
