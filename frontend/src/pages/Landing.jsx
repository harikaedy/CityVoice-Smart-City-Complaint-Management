import { Link } from 'react-router-dom'
import { UrgencyBadge } from '../components/UrgencyBadge.jsx'
import { ArrowRightIcon, PencilIcon, SearchIcon, SparkleIcon } from '../components/Icons.jsx'
import './Landing.css'

const STEPS = [
  {
    icon: PencilIcon,
    title: 'Describe',
    text: 'Tell us what is wrong and where, in your own words. Tamil or English both work.',
  },
  {
    icon: SparkleIcon,
    title: 'AI triages',
    text: 'In seconds our AI picks the category, routes it to the right department and sets the urgency.',
  },
  {
    icon: SearchIcon,
    title: 'Track',
    text: 'Get a ticket ID instantly and follow your complaint from New to Resolved.',
  },
]

export default function Landing() {
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero__inner">
          <div className="hero__copy">
            <span className="page-eyebrow">Citizen complaint portal</span>
            <h1 className="hero__title">
              Report a civic issue in your own words, Tamil or English.{' '}
              <span className="hero__title-accent">AI routes it to the right department instantly.</span>
            </h1>
            <p className="hero__lead">
              Broken streetlights, overflowing drains, potholes, water cuts: no forms to decode and no
              department to guess. Just describe the problem.
            </p>
            <div className="hero__ctas">
              <Link to="/submit" className="cv-btn cv-btn--primary cv-btn--lg">
                <PencilIcon size={20} />
                Report an issue
              </Link>
              <Link to="/track" className="cv-btn cv-btn--secondary cv-btn--lg">
                <SearchIcon size={20} />
                Track a complaint
              </Link>
            </div>
          </div>

          <figure className="hero__demo" aria-label="Example of AI triage">
            <div className="demo__input">
              <span className="demo__label">Citizen writes</span>
              <p lang="en">
                “Sewage overflowing near the government school gate for 3 days. Kids are walking through
                it.”
              </p>
              <span className="demo__loc">Ward 12, T. Nagar</span>
            </div>
            <div className="demo__arrow" aria-hidden="true">
              <SparkleIcon size={18} />
              <span>AI triage · ~2s</span>
            </div>
            <div className="demo__output">
              <span className="demo__label">CityVoice understands</span>
              <dl className="demo__tags">
                <div>
                  <dt>Category</dt>
                  <dd>Drainage &amp; Sewage</dd>
                </div>
                <div>
                  <dt>Routed to</dt>
                  <dd>Public Health Department</dd>
                </div>
                <div>
                  <dt>Urgency</dt>
                  <dd>
                    <UrgencyBadge urgency="Critical" />
                  </dd>
                </div>
              </dl>
            </div>
          </figure>
        </div>
      </section>

      <section className="how" aria-labelledby="how-title">
        <div className="how__inner">
          <h2 id="how-title" className="how__title">
            How it works
          </h2>
          <ol className="how__steps">
            {STEPS.map((step, i) => {
              const Icon = step.icon
              return (
                <li key={step.title} className="how__step">
                  <span className="how__icon" aria-hidden="true">
                    <Icon size={24} />
                  </span>
                  <span className="how__num">Step {i + 1}</span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                  {i < STEPS.length - 1 && (
                    <span className="how__connector" aria-hidden="true">
                      <ArrowRightIcon size={20} />
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </section>
    </div>
  )
}
