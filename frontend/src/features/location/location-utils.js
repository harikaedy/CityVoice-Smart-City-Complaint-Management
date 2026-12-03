/**
 * Small, dependency-free helpers for the location field (spec §7.3).
 * Kept apart from the map so the report box stays in the light first-load chunk.
 */

/** Chennai Corporation (Ripon Building) — the map's default centre. */
export const CHENNAI = Object.freeze({ lat: 13.0827, lng: 80.2707 })

// google.<tld>/maps…, maps.google.<tld>…, maps.app.goo.gl/…, goo.gl/maps/…
const MAPS_URL_RE =
  /^https?:\/\/(?:(?:www\.)?google\.[a-z.]{2,6}\/maps|maps\.google\.[a-z.]{2,6}\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/)\S*$/i

/** Returns the trimmed URL when `text` is a Google Maps link, else null. */
export function detectMapsLink(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (trimmed.length > 2048) return null
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  return MAPS_URL_RE.test(candidate) ? candidate : null
}

// ---------- Recent places (localStorage['cv:recent-places'], last 5) ----------

export const RECENT_PLACES_KEY = 'cv:recent-places'
const RECENT_MAX = 5

export function readRecentPlaces() {
  try {
    const raw = window.localStorage.getItem(RECENT_PLACES_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed)
      ? parsed.filter((p) => typeof p === 'string' && p.trim()).slice(0, RECENT_MAX)
      : []
  } catch {
    return []
  }
}

/** Put `place` first, de-duplicated (case-insensitive), keeping the last 5. */
export function rememberPlace(place) {
  const label = typeof place === 'string' ? place.trim() : ''
  if (label.length < 2) return readRecentPlaces()
  const next = [label, ...readRecentPlaces().filter((p) => p.toLowerCase() !== label.toLowerCase())].slice(
    0,
    RECENT_MAX,
  )
  try {
    window.localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next))
  } catch {
    // storage blocked: recents just aren't remembered
  }
  return next
}

// ---------- Geolocation ----------

/**
 * navigator.geolocation as a promise. Rejects with an Error whose `reason` is
 * 'unsupported' | 'insecure' | 'denied' | 'unavailable' | 'timeout'.
 * @returns {Promise<{lat: number, lng: number, accuracy: number | null}>}
 */
export function getCurrentPosition({ timeout = 12000, maximumAge = 30000, highAccuracy = true } = {}) {
  return new Promise((resolve, reject) => {
    const fail = (reason) => {
      const err = new Error(reason)
      err.reason = reason
      reject(err)
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      fail('insecure')
      return
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      fail('unsupported')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        }),
      (error) => {
        if (error?.code === 1) fail('denied')
        else if (error?.code === 3) fail('timeout')
        else fail('unavailable')
      },
      { enableHighAccuracy: highAccuracy, timeout, maximumAge },
    )
  })
}

/** True only when the user already granted location (no surprise permission prompt). */
export async function geolocationGranted() {
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' })
    return status?.state === 'granted'
  } catch {
    return false
  }
}

/** Short "lat, lng" for display (5 decimals ≈ 1 m). */
export function formatCoordinates(coordinates) {
  if (!coordinates) return ''
  return `${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)}`
}
