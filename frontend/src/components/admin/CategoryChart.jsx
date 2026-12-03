import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART_COLORS } from './chartColors.js'
import './admin.css'
import './Charts.css'

const ROW_HEIGHT = 34
const MIN_HEIGHT = 200

function buildData(byCategory) {
  return Object.entries(byCategory ?? {})
    .map(([name, count]) => ({ name, count: Number(count) || 0 }))
    .filter((d) => d.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

function CategoryTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const { name, count } = payload[0].payload
  return (
    <div className="adm-chart-tooltip">
      <p className="adm-chart-tooltip__title">{name}</p>
      <p className="adm-chart-tooltip__value">
        {count} complaint{count === 1 ? '' : 's'}
      </p>
    </div>
  )
}

/**
 * Horizontal bar chart of complaints per category. Clicking a bar toggles the
 * category filter (the Filters selects remain the keyboard-accessible path).
 */
export function CategoryChart({ byCategory, loading, error, activeCategory, onSelectCategory }) {
  // Stats are re-fetched every 10 s; key the memo on content, not identity,
  // so unchanged data doesn't rebuild (and re-animate) the chart.
  const dataKey = JSON.stringify(byCategory ?? {})
  const data = useMemo(() => buildData(JSON.parse(dataKey)), [dataKey])
  const height = Math.max(MIN_HEIGHT, data.length * ROW_HEIGHT + 24)

  let body
  if (loading) {
    body = (
      <div className="adm-chart-skeleton" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="adm-skeleton" />
        ))}
      </div>
    )
  } else if (error && data.length === 0) {
    body = (
      <div className="adm-state adm-state--error">
        <p className="adm-state__title">Chart unavailable</p>
        <p className="adm-state__text">{error}</p>
      </div>
    )
  } else if (data.length === 0) {
    body = (
      <div className="adm-state">
        <p className="adm-state__title">No complaints yet</p>
        <p className="adm-state__text">Categories will appear here as complaints arrive.</p>
      </div>
    )
  } else {
    body = (
      <div className="adm-chart" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 4 }}>
            <CartesianGrid horizontal={false} stroke={CHART_COLORS.border} strokeDasharray="3 3" />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: CHART_COLORS.textMuted, fontSize: 12 }}
              axisLine={{ stroke: CHART_COLORS.border }}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={150}
              tick={{ fill: CHART_COLORS.text, fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CategoryTooltip />} cursor={{ fill: CHART_COLORS.bg }} />
            <Bar
              dataKey="count"
              name="Complaints"
              radius={[0, 4, 4, 0]}
              maxBarSize={22}
              cursor="pointer"
              onClick={(entry) => {
                const name = entry?.payload?.name
                if (name && onSelectCategory) onSelectCategory(name)
              }}
            >
              {data.map((d) => {
                const isActive = d.name === activeCategory
                const dimmed = Boolean(activeCategory) && !isActive
                return (
                  <Cell
                    key={d.name}
                    fill={isActive ? CHART_COLORS.accent : CHART_COLORS.primary}
                    fillOpacity={dimmed ? 0.35 : 1}
                  />
                )
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }

  return (
    <section className="adm-card adm-chart-card" aria-labelledby="adm-category-chart-title">
      <div className="adm-card__head">
        <h2 className="adm-card__title" id="adm-category-chart-title">
          Complaints by category
        </h2>
        {data.length > 0 && !loading ? <p className="adm-card__hint">Click a bar to filter</p> : null}
      </div>
      {body}
    </section>
  )
}
