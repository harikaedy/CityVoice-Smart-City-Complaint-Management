import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createComplaint } from '../api/client.js'
import { Field, describedBy } from '../components/Field.jsx'
import { Spinner } from '../components/Spinner.jsx'
import { AlertIcon, MapPinIcon, SparkleIcon } from '../components/Icons.jsx'
import './Submit.css'

const DESC_MIN = 10
const DESC_MAX = 2000
const LOC_MIN = 2
const LOC_MAX = 200

const TRIAGE_STEPS = [
  'Reading your description…',
  'Identifying the category…',
  'Routing to the right department…',
  'Assessing urgency…',
]

const EXAMPLES = [
  {
    label: 'English example',
    lang: 'en',
    description:
      'Sewage has been overflowing near the government school gate for 3 days. The smell is terrible and children have to walk through the dirty water every morning.',
    location: 'Ward 12, near Govt. Higher Secondary School, T. Nagar, Chennai',
  },
  {
    label: 'தமிழ் உதாரணம்',
    lang: 'ta',
    description:
      'எங்கள் தெருவில் கடந்த ஒரு வாரமாக தெரு விளக்குகள் எரியவில்லை. இரவில் பெண்களும் குழந்தைகளும் நடக்க பயப்படுகிறார்கள்.',
    location: '4th Cross Street, Anna Nagar, Chennai',
  },
]

const EMPTY = { description: '', location: '', photoUrl: '' }

function validate(values) {
  const errors = {}
  const description = values.description.trim()
  const location = values.location.trim()
  const photoUrl = values.photoUrl.trim()

  if (!description) errors.description = 'Please describe the issue.'
  else if (description.length < DESC_MIN)
    errors.description = `Please add a little more detail (at least ${DESC_MIN} characters).`
  else if (description.length > DESC_MAX)
    errors.description = `Please keep the description under ${DESC_MAX} characters.`

  if (!location) errors.location = 'Please tell us where the issue is.'
  else if (location.length < LOC_MIN)
    errors.location = `Location must be at least ${LOC_MIN} characters.`
  else if (location.length > LOC_MAX)
    errors.location = `Please keep the location under ${LOC_MAX} characters.`

  if (photoUrl) {
    let ok = false
    try {
      const url = new URL(photoUrl)
      ok = url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
      ok = false
    }
    if (!ok) errors.photoUrl = 'Enter a full link starting with http:// or https://'
  }

  return errors
}

function friendlyError(err) {
  if (!err || typeof err.status !== 'number') {
    return {
      title: 'We could not reach CityVoice',
      text: 'Please check your internet connection and try again. Your complaint has not been submitted yet.',
    }
  }
  if (err.status === 401) {
    return {
      title: 'Your sign-in has expired',
      text: 'Copy your description somewhere safe, then use "Sign in" at the top right and submit again. Your complaint has not been submitted yet.',
    }
  }
  if (err.status === 422 || err.status === 400) {
    return {
      title: 'Some details need another look',
      text: 'Please check the description and location and try again.',
    }
  }
  if (err.status >= 500) {
    return {
      title: 'Something went wrong on our side',
      text: 'Your complaint was not submitted. Please try again in a moment.',
    }
  }
  return {
    title: 'Your complaint could not be submitted',
    text: err.message || 'Please try again.',
  }
}

export default function Submit() {
  const navigate = useNavigate()
  const [values, setValues] = useState(EMPTY)
  const [touched, setTouched] = useState({})
  const [attempted, setAttempted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [apiError, setApiError] = useState(null)
  const [triageStep, setTriageStep] = useState(0)

  const refs = {
    description: useRef(null),
    location: useRef(null),
    photoUrl: useRef(null),
  }
  const errorBannerRef = useRef(null)

  const errors = validate(values)
  const visibleError = (name) => (attempted || touched[name] ? errors[name] : undefined)
  const descLength = values.description.trim().length

  // Cycle the "AI is triaging" sub-steps while the request is in flight.
  useEffect(() => {
    if (!submitting) return undefined
    const id = setInterval(() => {
      setTriageStep((s) => Math.min(s + 1, TRIAGE_STEPS.length - 1))
    }, 900)
    return () => clearInterval(id)
  }, [submitting])

  useEffect(() => {
    if (apiError) errorBannerRef.current?.focus()
  }, [apiError])

  function handleChange(e) {
    const { name, value } = e.target
    setValues((v) => ({ ...v, [name]: value }))
    if (apiError) setApiError(null)
  }

  function handleBlur(e) {
    const { name } = e.target
    setTouched((t) => ({ ...t, [name]: true }))
  }

  function applyExample(example) {
    setValues({ description: example.description, location: example.location, photoUrl: '' })
    setTouched({})
    setAttempted(false)
    setApiError(null)
    refs.description.current?.focus()
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (submitting) return
    setAttempted(true)
    setApiError(null)

    const firstInvalid = ['description', 'location', 'photoUrl'].find((name) => errors[name])
    if (firstInvalid) {
      refs[firstInvalid].current?.focus()
      return
    }

    const body = {
      description: values.description.trim(),
      location: values.location.trim(),
    }
    const photoUrl = values.photoUrl.trim()
    if (photoUrl) body.photoUrl = photoUrl

    setTriageStep(0)
    setSubmitting(true)
    try {
      const complaint = await createComplaint(body)
      navigate('/confirmation', { state: { complaint } })
    } catch (err) {
      setApiError(friendlyError(err))
      setSubmitting(false)
    }
  }

  return (
    <div className="page page--narrow">
      <header className="page-header">
        <span className="page-eyebrow">Report an issue</span>
        <h1>What's the problem?</h1>
        <p>Describe it the way you would tell a neighbour. Our AI will categorize it and send it to the right department.</p>
      </header>

      <div className="examples" role="group" aria-label="Fill the form with an example complaint">
        <span className="examples__label">Try an example:</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.label}
            type="button"
            className="examples__chip"
            lang={ex.lang}
            onClick={() => applyExample(ex)}
            disabled={submitting}
          >
            {ex.label}
          </button>
        ))}
      </div>

      <form className="cv-card submit-form" onSubmit={handleSubmit} noValidate aria-busy={submitting}>
        {apiError && (
          <div className="cv-banner cv-banner--error" role="alert" tabIndex={-1} ref={errorBannerRef}>
            <AlertIcon className="cv-banner__icon" size={20} />
            <div>
              <strong>{apiError.title}</strong>
              <span>{apiError.text}</span>
            </div>
          </div>
        )}

        <Field
          id="description"
          label="Describe the issue"
          required
          hint="You can write in Tamil or English"
          error={visibleError('description')}
          counter={
            <span className={`cv-counter${descLength > DESC_MAX ? ' is-over' : ''}`}>
              {descLength} / {DESC_MAX}
              <span className="sr-only"> characters</span>
            </span>
          }
        >
          <textarea
            ref={refs.description}
            id="description"
            name="description"
            className="cv-input"
            rows={6}
            placeholder="e.g. Garbage has not been collected on our street for 5 days and stray dogs are spreading it everywhere."
            value={values.description}
            onChange={handleChange}
            onBlur={handleBlur}
            disabled={submitting}
            required
            aria-required="true"
            aria-invalid={Boolean(visibleError('description'))}
            aria-describedby={describedBy('description', {
              hint: true,
              error: visibleError('description'),
            })}
          />
        </Field>

        <Field id="location" label="Location" required hint="Street, area or landmark" error={visibleError('location')}>
          <div className="input-with-icon">
            <MapPinIcon className="input-with-icon__icon" size={18} />
            <input
              ref={refs.location}
              id="location"
              name="location"
              type="text"
              className="cv-input"
              placeholder="e.g. 2nd Main Road, Velachery, near the bus stop"
              autoComplete="street-address"
              value={values.location}
              onChange={handleChange}
              onBlur={handleBlur}
              disabled={submitting}
              required
              aria-required="true"
              aria-invalid={Boolean(visibleError('location'))}
              aria-describedby={describedBy('location', { hint: true, error: visibleError('location') })}
            />
          </div>
        </Field>

        <Field
          id="photoUrl"
          label="Photo link"
          optionalText="(optional)"
          hint="Paste a link to a photo of the issue, if you have one"
          error={visibleError('photoUrl')}
        >
          <input
            ref={refs.photoUrl}
            id="photoUrl"
            name="photoUrl"
            type="url"
            inputMode="url"
            className="cv-input"
            placeholder="https://"
            value={values.photoUrl}
            onChange={handleChange}
            onBlur={handleBlur}
            disabled={submitting}
            aria-invalid={Boolean(visibleError('photoUrl'))}
            aria-describedby={describedBy('photoUrl', { hint: true, error: visibleError('photoUrl') })}
          />
        </Field>

        <div className="submit-form__footer">
          <button type="submit" className="cv-btn cv-btn--primary cv-btn--lg cv-btn--block" disabled={submitting}>
            {submitting ? (
              <>
                <Spinner size={20} />
                AI is triaging your complaint…
              </>
            ) : (
              <>
                <SparkleIcon size={20} />
                Submit complaint
              </>
            )}
          </button>

          <div className="triage-status" role="status" aria-live="polite">
            {submitting ? (
              <span className="triage-status__step" key={triageStep}>
                <SparkleIcon size={16} />
                {TRIAGE_STEPS[triageStep]}
              </span>
            ) : (
              <span className="muted">Takes about 2 seconds. You will get a ticket ID right away.</span>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}
