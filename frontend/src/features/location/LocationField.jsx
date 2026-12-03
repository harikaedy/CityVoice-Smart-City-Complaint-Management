import { Suspense, useCallback, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Link2, Loader2, LocateFixed, Map as MapIcon, MapPin, X } from 'lucide-react'
import { parseMapsLink, reverseGeocode } from '@/api/client.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { formatNumber } from '@/lib/format.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { detectMapsLink, formatCoordinates, getCurrentPosition, readRecentPlaces } from './location-utils.js'

// Leaflet + its CSS + vaul only load when the citizen opens the map.
const loadMapSheet = () => import('./MapPickerSheet.jsx')
const MapPickerSheet = lazyWithRetry(loadMapSheet)
const preloadMapSheet = () => {
  loadMapSheet().catch(() => {})
}

function MapSheetFallback() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 mx-auto h-[70dvh] w-full rounded-t-2xl border-t bg-card p-4 sm:max-w-2xl">
      <div className="shimmer h-full rounded-xl" aria-hidden="true" />
    </div>
  )
}

const SOURCE_KEYS = { gps: 'location.source.gps', map: 'location.source.map', maps_link: 'location.source.mapsLink' }

/**
 * The location part of the report box (spec §7.3): type it (with recent
 * places), use my location, pick on map, or paste a Google Maps link.
 *
 * value: {location, coordinates, locationSource}; onChange(patch) merges into it.
 */
export function LocationField({ id, value, onChange, onBlur, error, inputRef, disabled }) {
  const { t, i18n } = useTranslation('citizen')
  const hintId = useId()
  const errorId = `${id}-error`
  const noticeId = useId()
  const linkInputId = useId()

  const [busy, setBusy] = useState(null) // null | 'gps' | 'link'
  const [notice, setNotice] = useState(null) // {tone: 'info' | 'warning' | 'error', text}
  const [linkMode, setLinkMode] = useState(false)
  const [linkText, setLinkText] = useState('')
  const [map, setMap] = useState({ requested: false, open: false, session: 0 })
  const seqRef = useRef(0)
  const linkInputRef = useRef(null)

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => inputRef?.current?.focus())
  }, [inputRef])

  /** Shared handling for geocoder failures: coordinates stay, the user types the name. */
  const geoFailure = useCallback(
    (err) => {
      if (err?.status === 429) {
        setNotice({ tone: 'warning', text: t('location.errors.rateLimited') })
      } else if (err?.status === 503 || err?.code === 'GEOCODING_UNAVAILABLE') {
        setNotice({ tone: 'warning', text: t('location.errors.geocodingUnavailable') })
        focusInput()
      } else {
        setNotice({ tone: 'warning', text: t('location.errors.lookupFailed') })
        focusInput()
      }
    },
    [focusInput, t],
  )

  const accuracyText = (accuracy) => {
    if (!Number.isFinite(accuracy)) return null
    const metres = Math.max(1, Math.round(accuracy))
    const formatted = formatNumber(metres, i18n.language)
    return metres > 200
      ? t('location.gps.accuracyLow', { metres: formatted })
      : t('location.gps.accuracy', { metres: formatted })
  }

  async function locateMe() {
    const seq = ++seqRef.current
    setBusy('gps')
    setNotice(null)
    let pos
    try {
      pos = await getCurrentPosition()
    } catch (err) {
      if (seq !== seqRef.current) return
      setBusy(null)
      setNotice({ tone: 'error', text: t(`location.gps.${err?.reason || 'unavailable'}`) })
      return
    }
    if (seq !== seqRef.current) return
    const coordinates = { lat: pos.lat, lng: pos.lng }
    onChange({ coordinates, locationSource: 'gps' })
    const accuracy = accuracyText(pos.accuracy)
    try {
      const res = await reverseGeocode(pos.lat, pos.lng)
      if (seq !== seqRef.current) return
      onChange({ location: res?.areaName || value.location, coordinates, locationSource: 'gps' })
      setNotice(accuracy ? { tone: pos.accuracy > 200 ? 'warning' : 'info', text: accuracy } : null)
    } catch (err) {
      if (seq !== seqRef.current) return
      geoFailure(err)
    } finally {
      if (seq === seqRef.current) setBusy(null)
    }
  }

  async function handleMapsLink(url) {
    const seq = ++seqRef.current
    setBusy('link')
    setNotice(null)
    try {
      const res = await parseMapsLink(url)
      if (seq !== seqRef.current) return
      onChange({
        location: res?.areaName || value.location,
        coordinates: { lat: res.lat, lng: res.lng },
        locationSource: 'maps_link',
      })
      setLinkMode(false)
      setLinkText('')
      setNotice(
        res?.outsideTamilNadu
          ? { tone: 'warning', text: t('location.link.outsideTamilNadu') }
          : { tone: 'info', text: t('location.link.found') },
      )
      focusInput()
    } catch (err) {
      if (seq !== seqRef.current) return
      if (err?.code === 'INVALID_MAPS_LINK' || err?.status === 422) {
        setNotice({ tone: 'error', text: t('location.link.invalid') })
      } else if (err?.status === 429) {
        setNotice({ tone: 'warning', text: t('location.errors.rateLimited') })
      } else if (err?.status === 503) {
        setNotice({ tone: 'warning', text: t('location.link.unavailable') })
      } else {
        setNotice({ tone: 'error', text: t('location.link.failed') })
      }
    } finally {
      if (seq === seqRef.current) setBusy(null)
    }
  }

  async function pasteMapsLink() {
    setNotice(null)
    try {
      const text = await navigator.clipboard?.readText?.()
      const url = detectMapsLink(text)
      if (url) {
        handleMapsLink(url)
        return
      }
      if (text) setNotice({ tone: 'info', text: t('location.link.clipboardNotLink') })
    } catch {
      // Clipboard read blocked or not supported: fall back to a paste box.
    }
    setLinkMode(true)
    requestAnimationFrame(() => linkInputRef.current?.focus())
  }

  function submitLink() {
    const url = detectMapsLink(linkText)
    if (url) handleMapsLink(url)
    else setNotice({ tone: 'error', text: t('location.link.notALink') })
  }

  function handleTyping(event) {
    const next = event.target.value
    // A Maps link pasted or dropped in without a paste event (some mobile keyboards).
    const url = detectMapsLink(next)
    if (url && !detectMapsLink(value.location)) {
      handleMapsLink(url)
      return
    }
    onChange({
      location: next,
      // Editing the name keeps a pin (e.g. after a failed lookup); no pin means typed text.
      locationSource: value.coordinates ? value.locationSource : next.trim() ? 'text' : null,
    })
  }

  function handlePaste(event) {
    const url = detectMapsLink(event.clipboardData?.getData('text') ?? '')
    if (!url) return
    event.preventDefault()
    handleMapsLink(url)
  }

  function removePin() {
    seqRef.current++
    setBusy(null)
    setNotice(null)
    onChange({ coordinates: null, locationSource: value.location.trim() ? 'text' : null })
    focusInput()
  }

  function onMapPick({ lat, lng, areaName, geocodeFailed }) {
    seqRef.current++
    setBusy(null)
    onChange({ location: areaName || value.location, coordinates: { lat, lng }, locationSource: 'map' })
    if (geocodeFailed || !areaName) {
      setNotice({ tone: 'warning', text: t('location.errors.geocodingUnavailable') })
      focusInput()
    } else {
      setNotice(null)
    }
  }

  const describedBy = [hintId, notice ? noticeId : null, error ? errorId : null].filter(Boolean).join(' ')
  // Read on render (a tiny localStorage string): always fresh after a submit elsewhere.
  const recents = !value.location.trim() && !disabled ? readRecentPlaces() : []
  const showRecents = recents.length > 0

  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {t('report.location.label')}
      </label>
      <p id={hintId} className="-mt-1 text-xs text-muted-foreground">
        {t('report.location.hint')}
      </p>

      <div className="relative">
        <MapPin
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          id={id}
          name="location"
          type="text"
          inputMode="text"
          autoComplete="street-address"
          maxLength={2048}
          value={value.location}
          onChange={handleTyping}
          onPaste={handlePaste}
          onBlur={onBlur}
          disabled={disabled}
          placeholder={t('report.location.placeholder')}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className="h-11 pl-9 sm:h-10"
        />
      </div>

      {showRecents && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            {t('location.recent')}
          </span>
          {recents.map((place) => (
            <button
              key={place}
              type="button"
              onClick={() => {
                onChange({ location: place, coordinates: null, locationSource: 'text' })
                setNotice(null)
              }}
              className="inline-flex min-h-11 max-w-56 items-center rounded-full border bg-card px-3 text-xs text-foreground transition-colors hover:bg-accent sm:min-h-8"
              aria-label={t('location.useRecent', { place })}
            >
              <span className="truncate">{place}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 sm:h-8"
          onClick={locateMe}
          disabled={disabled || busy !== null}
        >
          {busy === 'gps' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LocateFixed aria-hidden="true" />}
          {busy === 'gps' ? t('location.gps.locating') : t('location.gps.button')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 sm:h-8"
          disabled={disabled}
          onPointerEnter={preloadMapSheet}
          onFocus={preloadMapSheet}
          onClick={() => setMap((prev) => ({ requested: true, open: true, session: prev.session + 1 }))}
        >
          <MapIcon aria-hidden="true" />
          {t('location.map.button')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 sm:h-8"
          onClick={pasteMapsLink}
          disabled={disabled || busy !== null}
          aria-expanded={linkMode}
        >
          {busy === 'link' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
          {busy === 'link' ? t('location.link.reading') : t('location.link.button')}
        </Button>
      </div>

      {linkMode && (
        <div className="flex gap-2">
          <label htmlFor={linkInputId} className="sr-only">
            {t('location.link.inputLabel')}
          </label>
          <Input
            ref={linkInputRef}
            id={linkInputId}
            type="url"
            inputMode="url"
            value={linkText}
            onChange={(event) => setLinkText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault() // don't submit the report form
              submitLink()
            }}
            onPaste={(event) => {
              const url = detectMapsLink(event.clipboardData?.getData('text') ?? '')
              if (url) {
                event.preventDefault()
                setLinkText(url)
                handleMapsLink(url)
              }
            }}
            placeholder={t('location.link.placeholder')}
            className="h-11 sm:h-9"
          />
          <Button
            type="button"
            variant="soft"
            className="h-11 sm:h-9"
            onClick={submitLink}
            disabled={busy !== null || !linkText.trim()}
          >
            {t('location.link.use')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('location.link.close')}
            onClick={() => {
              setLinkMode(false)
              setLinkText('')
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}

      {value.coordinates && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-primary-text">
            <MapPin className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="truncate">
              {t(SOURCE_KEYS[value.locationSource] ?? 'location.source.pinned')}
              {' · '}
              <span className="font-mono">{formatCoordinates(value.coordinates)}</span>
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-11 sm:size-8"
            onClick={removePin}
            disabled={disabled}
            aria-label={t('location.removePin')}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}

      <p
        id={noticeId}
        aria-live="polite"
        className={cn(
          'text-xs empty:hidden',
          notice?.tone === 'error' && 'text-critical-text',
          notice?.tone === 'warning' && 'text-warning-text',
          notice?.tone === 'info' && 'text-muted-foreground',
        )}
      >
        {notice?.text ?? ''}
      </p>

      {error && (
        <p id={errorId} className="text-xs font-medium text-critical-text">
          {error}
        </p>
      )}

      {map.requested && (
        <Suspense fallback={map.open ? <MapSheetFallback /> : null}>
          <MapPickerSheet
            key={map.session}
            open={map.open}
            onOpenChange={(open) => setMap((prev) => ({ ...prev, open }))}
            initial={value.coordinates}
            onPick={onMapPick}
          />
        </Suspense>
      )}
    </div>
  )
}
