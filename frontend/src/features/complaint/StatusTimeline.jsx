import { useTranslation } from 'react-i18next'
import { Check, RotateCcw } from 'lucide-react'
import { STATUSES } from '@/api/constants.js'
import { formatDateTime } from '@/lib/format.js'
import { statusLabel } from '@/lib/labels.js'
import { cn } from '@/lib/utils'

const STEP_COPY = {
  New: 'timeline.copy.new',
  'In Progress': 'timeline.copy.inProgress',
  Resolved: 'timeline.copy.resolved',
}

const TONE = {
  // Soft fills with AA text tokens, so the step number stays readable in both themes.
  New: { dot: 'border border-primary/40 bg-primary-soft text-primary-text', ring: 'ring-primary/20' },
  'In Progress': { dot: 'border border-warning/40 bg-warning-bg text-warning-text', ring: 'ring-warning/20' },
  Resolved: { dot: 'border border-success/40 bg-success-bg text-success-text', ring: 'ring-success/20' },
}

const timeOf = (value) => {
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

function sortedHistory(complaint) {
  const raw = Array.isArray(complaint.statusHistory) ? complaint.statusHistory : []
  const entries = raw
    .filter((h) => h && typeof h.status === 'string')
    .map((h, i) => ({ ...h, i, ms: timeOf(h.at) }))
    .sort((a, b) => (a.ms !== null && b.ms !== null && a.ms !== b.ms ? a.ms - b.ms : a.i - b.i))
  if (entries.length === 0 && complaint.createdAt) return [{ status: 'New', at: complaint.createdAt }]
  return entries
}

function findLast(list, predicate) {
  for (let i = list.length - 1; i >= 0; i -= 1) if (predicate(list[i])) return list[i]
  return undefined
}

/**
 * New -> In Progress -> Resolved from `statusHistory`. Steps before the current
 * one that never happened are "skipped" (e.g. New -> Resolved); a Resolved entry
 * followed by In Progress is a reopen.
 */
function buildTimeline(complaint) {
  const history = sortedHistory(complaint)
  const current = complaint.status || history.at(-1)?.status || STATUSES[0]
  const currentIdx = STATUSES.indexOf(current)

  const steps = STATUSES.map((status, i) => {
    const entry = findLast(history, (h) => h.status === status)
    let state = 'upcoming'
    if (status === current) state = 'current'
    else if (currentIdx !== -1 && i < currentIdx) state = entry ? 'done' : 'skipped'
    return { status, state, at: state === 'done' || state === 'current' ? (entry?.at ?? null) : null }
  })

  const lastResolvedIdx = history.findLastIndex((h) => h.status === 'Resolved')
  const reopened =
    current === 'In Progress' && lastResolvedIdx !== -1
      ? history.slice(lastResolvedIdx + 1).find((h) => h.status === 'In Progress')
      : undefined

  return { steps, reopenedAt: reopened?.at ?? null }
}

/** The live status timeline (detail view and the public share page). */
export function StatusTimeline({ complaint }) {
  const { t, i18n } = useTranslation('citizen')
  const { steps, reopenedAt } = buildTimeline(complaint)

  return (
    <div className="grid gap-3">
      <ol className="grid">
        {steps.map((step, i) => {
          const reached = step.state === 'done' || step.state === 'current'
          const last = i === steps.length - 1
          return (
            <li
              key={step.status}
              aria-current={step.state === 'current' ? 'step' : undefined}
              className="relative grid grid-cols-[2rem_1fr] gap-3 pb-5 last:pb-0"
            >
              {!last && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-8 bottom-0 left-4 w-px -translate-x-1/2',
                    steps[i + 1].state === 'done' || steps[i + 1].state === 'current' ? 'bg-primary/40' : 'bg-border',
                  )}
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'relative z-10 grid size-8 place-items-center rounded-full text-xs font-semibold',
                  reached ? TONE[step.status].dot : 'border bg-card text-muted-foreground',
                  step.state === 'current' && `ring-4 ${TONE[step.status].ring}`,
                  step.state === 'skipped' && 'border-dashed',
                )}
              >
                {step.state === 'done' || (step.state === 'current' && step.status === 'Resolved') ? (
                  <Check className="size-4" strokeWidth={2.5} />
                ) : (
                  i + 1
                )}
              </span>
              <div className="grid min-w-0 gap-0.5 pt-1">
                <p className={cn('text-sm font-semibold', !reached && 'text-muted-foreground')}>
                  {statusLabel(t, step.status)}
                  {step.state === 'current' && (
                    <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-text">
                      {t('timeline.now')}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{t(STEP_COPY[step.status])}</p>
                <p className="text-xs text-muted-foreground">
                  {reached ? (
                    step.at ? (
                      <time dateTime={step.at}>{formatDateTime(step.at, i18n.language)}</time>
                    ) : (
                      t('timeline.reached')
                    )
                  ) : step.state === 'skipped' ? (
                    t('timeline.skipped')
                  ) : (
                    t('timeline.pending')
                  )}
                  <span className="sr-only">
                    {step.state === 'current'
                      ? ` (${t('timeline.srCurrent')})`
                      : step.state === 'done'
                        ? ` (${t('timeline.srDone')})`
                        : ''}
                  </span>
                </p>
              </div>
            </li>
          )
        })}
      </ol>

      {reopenedAt && (
        <p className="inline-flex items-center gap-2 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning-text">
          <RotateCcw className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {t('timeline.reopened', { date: formatDateTime(reopenedAt, i18n.language) })}
        </p>
      )}
    </div>
  )
}
