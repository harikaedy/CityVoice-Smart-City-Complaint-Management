import { UrgencyBadge } from './UrgencyBadge.jsx'
import { BuildingIcon, GaugeIcon, SparkleIcon, TagIcon } from './Icons.jsx'
import './AiTriage.css'

/** "How our AI categorized it": category, routed department, urgency and summary. */
export function AiTriage({ complaint, title = 'How our AI categorized it', headingLevel = 2, compact = false }) {
  const Heading = `h${headingLevel}`
  return (
    <section className={`cv-ai${compact ? ' cv-ai--compact' : ''}`}>
      <header className="cv-ai__header">
        <span className="cv-ai__icon" aria-hidden="true">
          <SparkleIcon size={20} />
        </span>
        <Heading className="cv-ai__title">{title}</Heading>
        <span className="cv-ai__chip">AI triage</span>
      </header>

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
