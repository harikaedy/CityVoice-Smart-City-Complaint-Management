import { STATUSES } from '../api/constants.js'
import { DateTime, parseDate } from './DateTime.jsx'
import { CheckIcon } from './Icons.jsx'
import './StatusTimeline.css'

const STEP_TONE = {
  New: 'new',
  'In Progress': 'progress',
  Resolved: 'resolved',
}

const STEP_COPY = {
  New: 'Complaint received and triaged by AI',
  'In Progress': 'Department is working on it',
  Resolved: 'Issue marked as resolved',
}

function sortedHistory(complaint) {
  const raw = Array.isArray(complaint.statusHistory) ? complaint.statusHistory : []
  const entries = raw
    .filter((h) => h && typeof h.status === 'string')
    .map((h, i) => ({ ...h, _i: i, _t: parseDate(h.at)?.getTime() ?? null }))
    .sort((a, b) => (a._t !== null && b._t !== null && a._t !== b._t ? a._t - b._t : a._i - b._i))
  if (entries.length === 0 && complaint.createdAt) {
    return [{ status: 'New', at: complaint.createdAt }]
  }
  return entries
}

function findLast(list, predicate) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (predicate(list[i])) return list[i]
  }
  return undefined
}

/** Builds the step model New -> In Progress -> Resolved from complaint.statusHistory. */
function buildSteps(complaint) {
  const history = sortedHistory(complaint)
  const current = complaint.status || history.at(-1)?.status || STATUSES[0]
  const currentIdx = STATUSES.indexOf(current)

  const steps = STATUSES.map((status, i) => {
    const entry = findLast(history, (h) => h.status === status)
    let state = 'upcoming'
    if (status === current) state = 'current'
    else if (currentIdx !== -1 && i < currentIdx) state = entry ? 'done' : 'skipped'
    return {
      status,
      state,
      at: state === 'done' || state === 'current' ? (entry?.at ?? null) : null,
    }
  })

  // Reopened: currently In Progress but a Resolved entry exists earlier in history.
  const lastResolvedIdx = history.findLastIndex((h) => h.status === 'Resolved')
  const reopenedEntry =
    current === 'In Progress' && lastResolvedIdx !== -1
      ? history.slice(lastResolvedIdx + 1).find((h) => h.status === 'In Progress')
      : undefined

  return { steps, reopenedAt: reopenedEntry?.at ?? null }
}

export function StatusTimeline({ complaint }) {
  const { steps, reopenedAt } = buildSteps(complaint)

  return (
    <div className="cv-timeline">
      <ol className="cv-timeline__list">
        {steps.map((step, i) => (
          <li
            key={step.status}
            className={`cv-timeline__step is-${step.state} tone-${STEP_TONE[step.status]}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            <span className="cv-timeline__marker" aria-hidden="true">
              {step.state === 'done' || (step.state === 'current' && step.status === 'Resolved') ? (
                <CheckIcon size={18} />
              ) : (
                <span className="cv-timeline__num">{i + 1}</span>
              )}
            </span>
            <span className="cv-timeline__body">
              <span className="cv-timeline__title">
                {step.status}
                {step.state === 'current' && <span className="cv-timeline__now">Current</span>}
              </span>
              <span className="cv-timeline__desc">{STEP_COPY[step.status]}</span>
              <span className="cv-timeline__time">
                {step.state === 'done' || step.state === 'current' ? (
                  step.at ? (
                    <DateTime value={step.at} />
                  ) : (
                    'Reached'
                  )
                ) : step.state === 'skipped' ? (
                  'Skipped'
                ) : (
                  'Pending'
                )}
                <span className="sr-only">
                  {step.state === 'current'
                    ? ' (current status)'
                    : step.state === 'done'
                      ? ' (completed)'
                      : ''}
                </span>
              </span>
            </span>
          </li>
        ))}
      </ol>

      {reopenedAt && (
        <p className="cv-timeline__note">
          This complaint was resolved earlier and reopened on <DateTime value={reopenedAt} />.
        </p>
      )}
    </div>
  )
}
