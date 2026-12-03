import { useCallback, useEffect, useRef, useState } from 'react'
import { geolocationGranted, getCurrentPosition } from '@/features/location/location-utils.js'

// Four decimals (about 11 m) is plenty for "within N km" and keeps the query stable.
const round4 = (n) => Math.round(n * 1e4) / 1e4

/**
 * The Near-me location. Asks the browser only when `locate()` is called (the
 * permission prompt appears on that tap). When permission was already granted,
 * it locates once on open, with no prompt.
 *
 * status: 'idle' | 'locating' | 'ready' | 'denied' | 'failed'
 * reason (failed/denied): 'unsupported' | 'insecure' | 'unavailable' | 'timeout' | 'denied'
 */
export function useNearLocation(active) {
  const [loc, setLoc] = useState({ status: 'idle', coords: null, reason: null })
  const seq = useRef(0)
  const autoStarted = useRef(false)

  const locate = useCallback(async () => {
    const id = ++seq.current
    setLoc((prev) => ({ ...prev, status: 'locating', reason: null }))
    try {
      const pos = await getCurrentPosition()
      if (id !== seq.current) return
      setLoc({ status: 'ready', coords: { lat: round4(pos.lat), lng: round4(pos.lng) }, reason: null })
    } catch (error) {
      if (id !== seq.current) return
      const reason = error?.reason ?? 'unavailable'
      setLoc({ status: reason === 'denied' ? 'denied' : 'failed', coords: null, reason })
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    geolocationGranted().then((granted) => {
      if (!granted || cancelled || autoStarted.current) return
      autoStarted.current = true
      locate()
    })
    return () => {
      cancelled = true
    }
  }, [active, locate])

  return { ...loc, locate }
}
