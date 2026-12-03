import { TriageBadge } from './TriageBadge.jsx'
import { UrgencyBadge } from './UrgencyBadge.jsx'
import { BuildingIcon, GaugeIcon, SparkleIcon, TagIcon } from './Icons.jsx'
import './AiTriage.css'

/**
 * "How our AI categorized it": category, routed department, urgency and summary.
 * When triage is still pending (AI was busy) or fell back to a default, the
 * "AI triage" chip is replaced by a TriageBadge so the result isn't presented
 * as a real AI decision; pending also shows the explanation sentence.
 */
export function AiTriage({ complaint, title = 'How our AI categorized it', headingLevel = 2, compact = false }) {
  const Heading = `h${headingLevel}`
  const triage = complaint.triage
  const pending = Boolean(triage?.pending)
  const fallback = !pending && triage?.source === 'fallback'

  return (
    <section className={`cv-ai${compact ? ' cv-ai--compact' : ''}${pending ? ' cv-ai--pending' : ''}`}>
      <header className="cv-ai__header">
        <span className="cv-ai__icon" aria-hidden="true">
          <SparkleIcon size={20} />
        </span>
        <Heading className="cv-ai__title">{title}</Heading>
        {fallback ? (
          <TriageBadge triage={triage} size="sm" />
        ) : (
          !pending && <span className="cv-ai__chip">AI triage</span>
        )}
      </header>

      {pending && <TriageBadge triage={triage} explain className="cv-ai__note" />}

      <dl className="cv-ai__grid">
        <div className="cv-ai__item">
          <dt>
            <TagIcon size={16} /> Category
          </dt>
          <dd>{complaint.category || 'General'}</dd>
        </div>
        <div className="cv-ai__item">
          <dt>
            <BuildingIcon size={16} /> Routed to
          </dt>
          <dd>{complaint.department || 'General Administration'}</dd>
        </div>
        <div className="cv-ai__item">
          <dt>
            <GaugeIcon size={16} /> Urgency
          </dt>
          <dd>
            <UrgencyBadge urgency={complaint.urgency} size={compact ? 'md' : 'lg'} />
          </dd>
        </div>
      </dl>

      {complaint.aiSummary && (
        <div className="cv-ai__summary">
          <span className="cv-ai__summary-label">AI summary</span>
          <p>{complaint.aiSummary}</p>
        </div>
      )}
    </section>
  )
}
