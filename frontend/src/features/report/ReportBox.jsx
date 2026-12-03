import { Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ChevronDown, ImageIcon, Loader2, RotateCcw, Send } from 'lucide-react'
import { createComplaint } from '@/api/client.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors.js'
import { formatNumber } from '@/lib/format.js'
import { notify } from '@/lib/notify.js'
import { cn } from '@/lib/utils'
import { LocationField } from '@/features/location/LocationField.jsx'
import { rememberPlace } from '@/features/location/location-utils.js'
import { EMPTY_DRAFT_VALUES, useSubmitDraft } from './useSubmitDraft.js'
import { PREVIEW_MIN_CHARS, useTriagePreview } from './useTriagePreview.js'

// Radix Dialog + Google Identity load only when a signed-out citizen submits.
const loadSignInDialog = () =>
  import('@/components/auth/SignInDialog.jsx').then((m) => ({ default: m.SignInDialog }))
const SignInDialog = lazyWithRetry(loadSignInDialog)
/** Warm a lazy chunk; a failure here is retried by the real lazy load later. */
const preload = (load) => () => {
  load().catch(() => {})
}
const preloadSignIn = preload(loadSignInDialog)
// The preview card (and its labels/badges) loads once the text is long enough to preview.
const loadPreviewCard = () => import('./PreviewCard.jsx').then((m) => ({ default: m.PreviewCard }))
const PreviewCard = lazyWithRetry(loadPreviewCard)
const loadSuccessCard = () => import('./SuccessCard.jsx').then((m) => ({ default: m.SuccessCard }))
const SuccessCard = lazyWithRetry(loadSuccessCard)

export const DESCRIPTION_MIN = 10
export const DESCRIPTION_MAX = 2000
const LOCATION_MIN = 2
const LOCATION_MAX = 200
const PHOTO_MAX = 2048
const FIELD_ORDER = ['description', 'location', 'photoUrl']

function isHttpUrl(value) {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.host)
  } catch {
    return false
  }
}

/** Field-level validation (spec §8.4: on blur and on submit, never per keystroke). */
function validateField(name, values, t) {
  if (name === 'description') {
    const text = values.description.trim()
    if (!text) return t('report.errors.descriptionRequired')
    if (text.length < DESCRIPTION_MIN) return t('report.errors.descriptionShort', { min: DESCRIPTION_MIN })
    if (text.length > DESCRIPTION_MAX) return t('report.errors.descriptionLong', { max: DESCRIPTION_MAX })
    return null
  }
  if (name === 'location') {
    const text = values.location.trim()
    if (!text) return values.coordinates ? t('report.errors.locationNameNeeded') : t('report.errors.locationRequired')
    if (text.length < LOCATION_MIN) return t('report.errors.locationShort', { min: LOCATION_MIN })
    if (text.length > LOCATION_MAX) return t('report.errors.locationLong', { max: LOCATION_MAX })
    return null
  }
  if (name === 'photoUrl') {
    const text = values.photoUrl.trim()
    if (!text) return null
    if (text.length > PHOTO_MAX || !isHttpUrl(text)) return t('report.errors.photoInvalid')
    return null
  }
  return null
}

function validateAll(values, t) {
  const errors = {}
  for (const name of FIELD_ORDER) {
    const message = validateField(name, values, t)
    if (message) errors[name] = message
  }
  return errors
}

function buildBody(values, previewId) {
  const body = {
    description: values.description.trim(),
    location: values.location.trim(),
  }
  const photoUrl = values.photoUrl.trim()
  if (photoUrl) body.photoUrl = photoUrl
  if (previewId) body.previewId = previewId
  if (values.coordinates) {
    body.coordinates = { lat: values.coordinates.lat, lng: values.coordinates.lng }
    body.locationSource = values.locationSource && values.locationSource !== 'text' ? values.locationSource : 'map'
  } else {
    body.locationSource = 'text'
  }
  return body
}

/**
 * The "one smart box" (spec §7.1), shared by Home (inline) and /report.
 * Autosaves to sessionStorage, previews the AI triage, asks for sign-in only
 * at submit (and then auto-submits the same draft with the same idempotency
 * key), and turns into a success card.
 */
export function ReportBox({ autoFocus = false, className }) {
  const { t, i18n } = useTranslation('citizen')
  const { user, status: authStatus } = useAuth()
  const draft = useSubmitDraft()
  const uid = useId()
  const ids = {
    description: `${uid}-description`,
    location: `${uid}-location`,
    photoUrl: `${uid}-photo`,
  }

  const [values, setValues] = useState(draft.initialValues)
  const [errors, setErrors] = useState({})
  const [submit, setSubmit] = useState({ status: 'idle', error: null }) // idle | submitting | error
  const [created, setCreated] = useState(null)
  const [signIn, setSignIn] = useState({ requested: false, open: false, reason: null })
  const [restored, setRestored] = useState(draft.restored)
  const [photoOpen, setPhotoOpen] = useState(Boolean(draft.initialValues.photoUrl))

  const descriptionRef = useRef(null)
  const locationRef = useRef(null)
  const photoRef = useRef(null)
  const bannerRef = useRef(null)
  const valuesRef = useRef(values)

  const preview = useTriagePreview({
    description: values.description,
    initialCount: draft.initialPreviews,
    onCountChange: draft.setPreviews,
  })
  const previewIdRef = useRef(preview.previewId)

  useEffect(() => {
    valuesRef.current = values
    previewIdRef.current = preview.previewId
  })

  // Autosave every change (debounced inside the hook).
  const { save } = draft
  useEffect(() => {
    if (!created) save(values)
  }, [values, created, save])

  const update = useCallback((patch) => {
    setValues((prev) => ({ ...prev, ...patch }))
    setErrors((prev) => {
      // Clear a field's error as soon as it is fixed; never add errors while typing.
      const touched = Object.keys(patch).filter((k) => prev[k] || (k === 'coordinates' && prev.location))
      if (touched.length === 0) return prev
      const next = { ...prev }
      const merged = { ...valuesRef.current, ...patch }
      for (const key of touched) {
        const field = key === 'coordinates' || key === 'locationSource' ? 'location' : key
        if (!validateField(field, merged, t)) delete next[field]
      }
      return next
    })
  }, [t])

  const blurValidate = (name) => {
    const value = valuesRef.current
    const touchedEmpty = name !== 'photoUrl' && !value[name]?.trim?.()
    if (touchedEmpty) return // don't scold an untouched empty field on a stray blur
    const message = validateField(name, value, t)
    setErrors((prev) => {
      if ((prev[name] ?? null) === message) return prev
      const next = { ...prev }
      if (message) next[name] = message
      else delete next[name]
      return next
    })
  }

  const focusFirstError = (errs) => {
    const first = FIELD_ORDER.find((name) => errs[name])
    if (!first) return false
    if (first === 'photoUrl') setPhotoOpen(true)
    const target = { description: descriptionRef, location: locationRef, photoUrl: photoRef }[first]
    requestAnimationFrame(() => target.current?.focus())
    return true
  }

  const openSignIn = (reason) => {
    preloadSignIn()
    setSignIn({ requested: true, open: true, reason })
  }

  async function send() {
    const body = buildBody(valuesRef.current, previewIdRef.current)
    const idempotencyKey = draft.keyFor(body)
    setSubmit({ status: 'submitting', error: null })
    preload(loadSuccessCard)() // fetch the success card while the request is in flight
    try {
      const complaint = await createComplaint(body, { idempotencyKey })
      rememberPlace(body.location)
      draft.clear()
      preview.reset()
      setCreated(complaint)
      setValues({ ...EMPTY_DRAFT_VALUES })
      setErrors({})
      setRestored(false)
      setPhotoOpen(false)
      setSubmit({ status: 'idle', error: null })
      notify.success(t('toast.submitted', { ns: 'common', ticketId: complaint.ticketId }))
    } catch (err) {
      if (err?.status === 401) {
        // Session ended: sign in again, then the same draft and key go through.
        setSubmit({ status: 'idle', error: null })
        openSignIn(t('report.signInAgain'))
        return
      }
      if (err?.code === 'IDEMPOTENCY_KEY_REUSED') draft.discardKey()
      if (err?.status === 422) {
        // The server disagreed with our checks: show it under the form, keep everything.
        const local = validateAll(valuesRef.current, t)
        setErrors(local)
        focusFirstError(local)
      }
      setSubmit({ status: 'error', error: errorMessage(err) })
      requestAnimationFrame(() => bannerRef.current?.focus())
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    // The session check takes a moment on first load; the button is disabled meanwhile.
    if (submit.status === 'submitting' || authStatus === 'loading') return
    const errs = validateAll(values, t)
    setErrors(errs)
    if (focusFirstError(errs)) return
    if (!user) {
      openSignIn(null)
      return
    }
    send()
  }

  function discardDraft() {
    draft.clear()
    preview.reset()
    setValues({ ...EMPTY_DRAFT_VALUES })
    setErrors({})
    setRestored(false)
    setPhotoOpen(false)
    setSubmit({ status: 'idle', error: null })
    descriptionRef.current?.focus()
  }

  function reportAnother() {
    setCreated(null)
    requestAnimationFrame(() => descriptionRef.current?.focus())
  }

  // Focus the description on the full-screen /report page (desktop only; phones
  // would pop the keyboard over the page before the user has read it).
  useEffect(() => {
    if (autoFocus && window.matchMedia?.('(pointer: fine)').matches) descriptionRef.current?.focus()
  }, [autoFocus])

  if (created) {
    return (
      <Suspense fallback={<div className="shimmer h-72 rounded-2xl" aria-hidden="true" />}>
        <SuccessCard complaint={created} onReset={reportAnother} />
      </Suspense>
    )
  }

  const descLength = values.description.trim().length
  const busy = submit.status === 'submitting'
  const counterTone =
    descLength > DESCRIPTION_MAX ? 'text-critical-text' : descLength >= DESCRIPTION_MIN ? 'text-muted-foreground' : 'text-muted-foreground/80'
  const describe = (name, ...extra) =>
    [...extra, errors[name] ? `${ids[name]}-error` : null].filter(Boolean).join(' ') || undefined

  return (
    <>
      <form
        noValidate
        onSubmit={handleSubmit}
        aria-busy={busy}
        className={cn('grid gap-5 rounded-2xl border bg-card p-4 shadow-card sm:p-6', className)}
      >
        <div className="grid gap-2">
          <div className="flex items-end justify-between gap-3">
            <label htmlFor={ids.description} className="text-base font-semibold">
              {t('report.description.label')}
            </label>
            <span id={`${ids.description}-counter`} className={cn('font-mono text-xs', counterTone)}>
              {t('report.description.counter', {
                n: formatNumber(descLength, i18n.language),
                max: formatNumber(DESCRIPTION_MAX, i18n.language),
              })}
            </span>
          </div>
          <Textarea
            ref={descriptionRef}
            id={ids.description}
            name="description"
            rows={4}
            value={values.description}
            onChange={(event) => {
              update({ description: event.target.value })
              if (event.target.value.trim().length >= PREVIEW_MIN_CHARS) preload(loadPreviewCard)()
            }}
            onBlur={() => {
              blurValidate('description')
              preview.flush()
            }}
            disabled={busy}
            placeholder={t('report.description.placeholder')}
            aria-invalid={Boolean(errors.description) || undefined}
            aria-describedby={describe('description', `${ids.description}-hint`, `${ids.description}-counter`)}
            className="min-h-32 resize-y bg-background text-base leading-relaxed sm:min-h-28 md:text-[15px]"
          />
          <p id={`${ids.description}-hint`} className="text-xs text-muted-foreground">
            {t('report.description.hint', { min: DESCRIPTION_MIN })}
          </p>
          {errors.description && (
            <p id={`${ids.description}-error`} className="text-xs font-medium text-critical-text">
              {errors.description}
            </p>
          )}
        </div>

        {(preview.preview || preview.loading) && (
          <Suspense fallback={null}>
            <PreviewCard preview={preview.preview} loading={preview.loading} />
          </Suspense>
        )}

        <LocationField
          id={ids.location}
          inputRef={locationRef}
          value={values}
          onChange={update}
          onBlur={() => blurValidate('location')}
          error={errors.location}
          disabled={busy}
        />

        <div className="grid gap-2">
          {!photoOpen ? (
            <button
              type="button"
              onClick={() => {
                setPhotoOpen(true)
                requestAnimationFrame(() => photoRef.current?.focus())
              }}
              className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground sm:min-h-8"
              aria-expanded="false"
            >
              <ImageIcon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              {t('report.photo.toggle')}
              <ChevronDown className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <>
              <label htmlFor={ids.photoUrl} className="text-sm font-medium">
                {t('report.photo.label')}{' '}
                <span className="font-normal text-muted-foreground">({t('actions.optional', { ns: 'common' })})</span>
              </label>
              <Input
                ref={photoRef}
                id={ids.photoUrl}
                name="photoUrl"
                type="url"
                inputMode="url"
                value={values.photoUrl}
                onChange={(event) => update({ photoUrl: event.target.value })}
                onBlur={() => blurValidate('photoUrl')}
                disabled={busy}
                placeholder={t('report.photo.placeholder')}
                aria-invalid={Boolean(errors.photoUrl) || undefined}
                aria-describedby={describe('photoUrl', `${ids.photoUrl}-hint`)}
                className="h-11 sm:h-10"
              />
              <p id={`${ids.photoUrl}-hint`} className="text-xs text-muted-foreground">
                {t('report.photo.hint')}
              </p>
              {errors.photoUrl && (
                <p id={`${ids.photoUrl}-error`} className="text-xs font-medium text-critical-text">
                  {errors.photoUrl}
                </p>
              )}
            </>
          )}
        </div>

        {submit.status === 'error' && submit.error && (
          <div
            ref={bannerRef}
            tabIndex={-1}
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-critical/30 bg-critical-bg p-3 text-sm text-critical-text outline-none"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <div className="grid gap-1">
              <p className="font-medium">{t('report.errors.submitFailed')}</p>
              <p>{submit.error}</p>
              <p className="text-xs opacity-90">{t('report.errors.keptDraft')}</p>
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-h-5 text-xs text-muted-foreground">
            {restored && (values.description || values.location) ? (
              <span className="inline-flex flex-wrap items-center gap-x-2">
                {t('report.draftRestored')}
                <button
                  type="button"
                  onClick={discardDraft}
                  className="inline-flex min-h-11 items-center gap-1 font-medium text-primary-text underline-offset-4 hover:underline sm:min-h-6"
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  {t('report.clearDraft')}
                </button>
              </span>
            ) : (
              t('report.autosaved')
            )}
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={busy || authStatus === 'loading'}
            className="w-full sm:w-auto"
            onPointerEnter={user ? undefined : preloadSignIn}
            onFocus={user ? undefined : preloadSignIn}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
            {busy ? t('report.submitting') : t('report.submit')}
          </Button>
        </div>
        <p className="sr-only" aria-live="polite">
          {busy ? t('report.submitting') : ''}
        </p>
      </form>

      {signIn.requested && (
        <Suspense fallback={null}>
          <SignInDialog
            open={signIn.open}
            onOpenChange={(open) => setSignIn((prev) => ({ ...prev, open }))}
            reason={signIn.reason || t('report.signInToSubmit')}
            onSignedIn={() => send()}
          />
        </Suspense>
      )}
    </>
  )
}
