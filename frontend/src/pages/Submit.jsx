import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createComplaint } from '../api/client.js'
import { Field, describedBy } from '../components/Field.jsx'
import { Spinner } from '../components/Spinner.jsx'
import { AlertIcon, CheckCircleIcon, MapPinIcon, SparkleIcon } from '../components/Icons.jsx'
import { useSubmitDraft } from '../components/useSubmitDraft.js'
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

// The server's triage budget is ~8 s; past this we stop waiting and let the user
// retry. The retry reuses the same idempotency key, so a request that did land
// is replayed instead of duplicated (F8).
const SUBMIT_TIMEOUT_MS = 25000

// Full-page navigation on purpose: after a 401 the in-memory auth state still
// says "signed in", so an SPA link to /login would bounce straight back here.
// A reload re-checks the session; the draft survives in sessionStorage.
const LOGIN_AGAIN_HREF = '/login?next=%2Fsubmit'

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Request timed out')
      err.code = 'TIMEOUT'
      reject(err)
    }, ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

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
  if (err?.code === 'TIMEOUT') {
    return {
      title: 'This is taking longer than expected',
      text: 'Your draft is saved. Press "Submit complaint" again to retry. If the first attempt went through, you will not get a duplicate.',
    }
  }
  if (!err || typeof err.status !== 'number') {
    return {
      title: 'We could not reach CityVoice',
      text: 'Please check your internet connection and try again. Your draft is saved, and retrying will not create a duplicate complaint.',
    }
  }
  if (err.status === 401) {
    return {
      title: 'Your sign-in has expired.',
      text: 'Your draft is saved. Sign in again and it will be restored.',
      action: 'login',
    }
  }
  if (err.status === 409 && err.code === 'IDEMPOTENCY_KEY_REUSED') {
    return {
      title: 'Please submit again',
      text: 'Your complaint changed since the last attempt, so it needs to be sent fresh. Press "Submit complaint" again.',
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
      text: 'Please try again in a moment. Your draft is saved, and retrying will not create a duplicate complaint.',
    }
  }
  return {
    title: 'Your complaint could not be submitted',
    text: err.message || 'Please try again.',
  }
}

export default function Submit() {
  const navigate = useNavigate()
  const { initialValues, restored, save: saveDraft, keyFor, discardKey, clear: clearDraft } = useSubmitDraft()
  const [values, setValues] = useState(initialValues)
  const [showRestored, setShowRestored] = useState(restored)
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
  // Bumped per attempt and on unmount, so a late (timed-out) response is ignored.
  const attemptRef = useRef(0)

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

  // F15: debounced auto-save of the form to sessionStorage.
  useEffect(() => {
    saveDraft(values)
  }, [values, saveDraft])

  useEffect(
    () => () => {
      attemptRef.current += 1
    },
    [],
  )

  function handleChange(e) {
    const { name, value } = e.target
    setValues((v) => ({ ...v, [name]: value }))
    if (apiError) setApiError(null)
  }

  function handleBlur(e) {
    const { name } = e.target
    setTouched((t) => ({ ...t, [name]: true }))
  }

  function handleClearDraft() {
    clearDraft()
    setValues(EMPTY)
    setTouched({})
    setAttempted(false)
    setApiError(null)
    setShowRestored(false)
    refs.description.current?.focus()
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

    // Same body as an unanswered earlier attempt -> same key; anything else -> new key.
    const idempotencyKey = keyFor(body)
    const attempt = ++attemptRef.current

    setTriageStep(0)
    setSubmitting(true)
    try {
      // A replayed response (same key) is the original complaint: same path as a fresh one.
      const complaint = await withTimeout(createComplaint(body, { idempotencyKey }), SUBMIT_TIMEOUT_MS)
      if (attempt !== attemptRef.current) return
      clearDraft()
      navigate('/confirmation', { state: { complaint } })
    } catch (err) {
      if (attempt !== attemptRef.current) return
      // The key was already used for a different body: start over with a new one.
      if (err?.status === 409 && err?.code === 'IDEMPOTENCY_KEY_REUSED') discardKey()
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
        {showRestored && (
          <div className="cv-banner cv-banner--info draft-note" role="status">
            <CheckCircleIcon className="cv-banner__icon" size={20} />
            <span className="draft-note__text">Restored your unsent draft</span>
            <div className="draft-note__actions">
              <button
                type="button"
                className="cv-btn cv-btn--secondary draft-note__btn"
                onClick={handleClearDraft}
                disabled={submitting}
              >
                Clear draft
              </button>
              <button
                type="button"
                className="draft-note__dismiss"
                aria-label="Dismiss restored draft message"
                onClick={() => setShowRestored(false)}
              >
                <span aria-hidden="true">&times;</span>
              </button>
            </div>
          </div>
        )}

        {apiError && (
          <div className="cv-banner cv-banner--error" role="alert" tabIndex={-1} ref={errorBannerRef}>
            <AlertIcon className="cv-banner__icon" size={20} />
            <div className="submit-error">
              <strong>{apiError.title}</strong>
              <span>{apiError.text}</span>
              {apiError.action === 'login' && (
                <a href={LOGIN_AGAIN_HREF} className="cv-btn cv-btn--primary submit-error__action">
                  Sign in again
                </a>
              )}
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
