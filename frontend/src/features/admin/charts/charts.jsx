import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { STATUSES, URGENCIES } from '@/api/constants.js'
import { categoryLabel, statusLabel, urgencyLabel } from '@/lib/labels.js'
import { formatDate, formatNumber } from '@/lib/format.js'
import { cn } from '@/lib/utils'
import { STATUS_COLOR, URGENCY_COLOR, useChartPalette } from '../use-chart-palette.js'

/*
 * Recharts lives only in this lazily loaded chunk (spec §3 performance budget).
 * Colours come from CSS variables at render time and the charts are keyed on
 * the palette, so they redraw when the theme changes.
 */

const DOT = {
  primary: 'bg-primary',
  warning: 'bg-warning',
  success: 'bg-success',
  critical: 'bg-critical',
}

function usePaletteKey(palette) {
  return useMemo(() => Object.values(palette).join('|'), [palette])
}

function TooltipBox({ active, payload, label, labelFor }) {
  const { t, i18n } = useTranslation('official')
  if (!active || !payload?.length) return null
  const item = payload[0]
  const name = labelFor ? labelFor(item.payload?.name ?? label) : (item.payload?.name ?? label)
  const count = Number(item.value) || 0
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="font-medium">{name}</p>
      <p className="text-muted-foreground">
        {t('charts.count', { count, formatted: formatNumber(count, i18n.language) })}
      </p>
    </div>
  )
}

/** Visually hidden list of the plotted values, for screen readers. */
function SrValues({ rows, labelFor }) {
  const { t } = useTranslation('official')
  return (
    <ul className="sr-only">
      {rows.map((row) => (
        <li key={row.name}>
          {labelFor(row.name)}: {t('charts.count', { count: row.count, formatted: String(row.count) })}
        </li>
      ))}
    </ul>
  )
}

const toRows = (counts) =>
  Object.entries(counts ?? {})
    .map(([name, count]) => ({ name, count: Number(count) || 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

/** Horizontal bars per category. Selecting a bar toggles the category filter. */
export function CategoryBars({ counts, active, onSelect, tall = false }) {
  const { t } = useTranslation('official')
  const palette = useChartPalette()
  const paletteKey = usePaletteKey(palette)
  const rows = useMemo(() => toRows(counts), [counts])
  const labelFor = (name) => categoryLabel(t, name)

  return (
    <div className={cn('w-full', tall ? 'h-96' : 'h-72')}>
      <SrValues rows={rows} labelFor={labelFor} />
      <ResponsiveContainer key={paletteKey} width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid horizontal={false} stroke={palette.border} strokeDasharray="3 3" />
          <XAxis
            type="number"
            allowDecimals={false}
            tick={{ fill: palette.muted, fontSize: 12 }}
            axisLine={{ stroke: palette.border }}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={140}
            tickFormatter={labelFor}
            tick={{ fill: palette.foreground, fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<TooltipBox labelFor={labelFor} />} cursor={{ fill: palette.accent }} />
          <Bar
            dataKey="count"
            radius={[0, 6, 6, 0]}
            maxBarSize={22}
            cursor={onSelect ? 'pointer' : undefined}
            onClick={(entry) => {
              const name = entry?.payload?.name ?? entry?.name
              if (name && onSelect) onSelect(name)
            }}
          >
            {rows.map((row) => (
              <Cell
                key={row.name}
                fill={row.name === active ? palette.chart2 : palette.chart1}
                fillOpacity={active && row.name !== active ? 0.35 : 1}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Donut of New / In Progress / Resolved with a total in the middle and a clickable legend. */
export function StatusDonut({ counts, active, onSelect, tall = false }) {
  const { t, i18n } = useTranslation('official')
  const palette = useChartPalette()
  const paletteKey = usePaletteKey(palette)
  const rows = useMemo(
    () => STATUSES.map((name) => ({ name, count: Number(counts?.[name]) || 0 })),
    [counts],
  )
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const labelFor = (name) => statusLabel(t, name)

  return (
    <div className="grid gap-3">
      <div className={cn('relative w-full', tall ? 'h-72' : 'h-56')}>
        <ResponsiveContainer key={paletteKey} width="100%" height="100%">
          <PieChart>
            <Tooltip content={<TooltipBox labelFor={labelFor} />} />
            <Pie
              data={rows.filter((row) => row.count > 0)}
              dataKey="count"
              nameKey="name"
              innerRadius="62%"
              outerRadius="90%"
              paddingAngle={2}
              stroke={palette.card}
              strokeWidth={2}
              cursor={onSelect ? 'pointer' : undefined}
              onClick={(entry) => {
                const name = entry?.payload?.name ?? entry?.name
                if (name && onSelect) onSelect(name)
              }}
            >
              {rows
                .filter((row) => row.count > 0)
                .map((row) => (
                  <Cell
                    key={row.name}
                    fill={palette[STATUS_COLOR[row.name]]}
                    fillOpacity={active && row.name !== active ? 0.35 : 1}
                  />
                ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center" aria-hidden="true">
          <span className="font-mono text-2xl font-semibold tabular-nums">{formatNumber(total, i18n.language)}</span>
          <span className="text-xs text-muted-foreground">{t('charts.total')}</span>
        </div>
      </div>
      <Legend rows={rows} total={total} active={active} onSelect={onSelect} labelFor={labelFor} colorOf={STATUS_COLOR} />
    </div>
  )
}

/** Vertical bars Critical / High / Low. */
export function UrgencyBars({ counts, active, onSelect }) {
  const { t } = useTranslation('official')
  const palette = useChartPalette()
  const paletteKey = usePaletteKey(palette)
  const rows = useMemo(
    () => URGENCIES.map((name) => ({ name, count: Number(counts?.[name]) || 0 })),
    [counts],
  )
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const labelFor = (name) => urgencyLabel(t, name)

  return (
    <div className="grid gap-3">
      <div className="h-56 w-full">
        <ResponsiveContainer key={paletteKey} width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: -16 }}>
            <CartesianGrid vertical={false} stroke={palette.border} strokeDasharray="3 3" />
            <XAxis
              dataKey="name"
              tickFormatter={labelFor}
              tick={{ fill: palette.foreground, fontSize: 12 }}
              axisLine={{ stroke: palette.border }}
              tickLine={false}
            />
            <YAxis allowDecimals={false} tick={{ fill: palette.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip content={<TooltipBox labelFor={labelFor} />} cursor={{ fill: palette.accent }} />
            <Bar
              dataKey="count"
              radius={[6, 6, 0, 0]}
              maxBarSize={56}
              cursor={onSelect ? 'pointer' : undefined}
              onClick={(entry) => {
                const name = entry?.payload?.name ?? entry?.name
                if (name && onSelect) onSelect(name)
              }}
            >
              {rows.map((row) => (
                <Cell
                  key={row.name}
                  fill={palette[URGENCY_COLOR[row.name]]}
                  fillOpacity={active && row.name !== active ? 0.35 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend rows={rows} total={total} active={active} onSelect={onSelect} labelFor={labelFor} colorOf={URGENCY_COLOR} />
    </div>
  )
}

/** New complaints per day. `points`: [{ day: 'YYYY-MM-DD', count }] oldest first. */
export function TrendArea({ points }) {
  const { t, i18n } = useTranslation('official')
  const palette = useChartPalette()
  const paletteKey = usePaletteKey(palette)
  const lng = i18n.language
  const labelFor = (day) => formatDate(`${day}T00:00:00`, lng, { year: undefined })
  const rows = points.map((p) => ({ name: p.day, count: p.count }))

  return (
    <div className="h-64 w-full sm:h-72">
      <SrValues rows={rows.filter((row) => row.count > 0)} labelFor={labelFor} />
      <ResponsiveContainer key={paletteKey} width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: -16 }}>
          <defs>
            <linearGradient id="cv-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.chart1} stopOpacity={0.35} />
              <stop offset="100%" stopColor={palette.chart1} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={palette.border} strokeDasharray="3 3" />
          <XAxis
            dataKey="name"
            tickFormatter={labelFor}
            tick={{ fill: palette.muted, fontSize: 12 }}
            axisLine={{ stroke: palette.border }}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis allowDecimals={false} tick={{ fill: palette.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip content={<TooltipBox labelFor={labelFor} />} cursor={{ stroke: palette.border }} />
          <Area
            type="monotone"
            dataKey="count"
            name={t('analytics.trendSeries')}
            stroke={palette.chart1}
            strokeWidth={2}
            fill="url(#cv-trend-fill)"
            activeDot={{ r: 4, fill: palette.chart1, stroke: palette.card, strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Legend rows double as the keyboard path for chart filtering. */
function Legend({ rows, total, active, onSelect, labelFor, colorOf }) {
  const { t, i18n } = useTranslation('official')
  return (
    <ul className="grid gap-1">
      {rows.map((row) => {
        const pct = total > 0 ? Math.round((row.count / total) * 100) : 0
        const content = (
          <>
            <span className={cn('size-2.5 shrink-0 rounded-full', DOT[colorOf[row.name]])} aria-hidden="true" />
            <span className="flex-1 truncate text-left">{labelFor(row.name)}</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {formatNumber(row.count, i18n.language)} · {pct}%
            </span>
          </>
        )
        return (
          <li key={row.name}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(row.name)}
                aria-pressed={active === row.name}
                title={t('charts.filterBy', { value: labelFor(row.name) })}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-sm transition-colors hover:bg-accent',
                  active === row.name && 'bg-accent font-medium',
                )}
              >
                {content}
              </button>
            ) : (
              <div className="flex min-h-9 items-center gap-2 px-2 text-sm">{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
