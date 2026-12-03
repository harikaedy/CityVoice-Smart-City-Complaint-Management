import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Crosshair, Loader2, MapPin } from 'lucide-react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { reverseGeocode } from '@/api/client.js'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { cn } from '@/lib/utils'
import { MAP_THEME_CLASSES, OSM_ATTRIBUTION, OSM_TILE_URL } from './leaflet-setup.js'
import { CHENNAI, formatCoordinates, geolocationGranted, getCurrentPosition } from './location-utils.js'

const GEOCODE_DELAY_MS = 700 // a dragged pin settles before we ask (Nominatim: 1 req/s)

/** Tap/click drops the pin; keeps Leaflet sized to the sheet as it animates in. */
function MapBehaviour({ onPick }) {
  const map = useMap()
  useMapEvents({
    click(event) {
      onPick({ lat: event.latlng.lat, lng: event.latlng.lng })
    },
  })
  useEffect(() => {
    const container = map.getContainer()
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(container)
    return () => observer.disconnect()
  }, [map])
  return null
}

/** Re-centres the map when we learn the user's position after opening. */
function Recenter({ center }) {
  const map = useMap()
  useEffect(() => {
    if (center) map.setView([center.lat, center.lng], Math.max(map.getZoom(), 16))
  }, [center, map])
  return null
}

function DraggablePin({ position, onMove, label }) {
  const handlers = useMemo(
    () => ({
      dragend(event) {
        const latlng = event.target.getLatLng()
        onMove({ lat: latlng.lat, lng: latlng.lng })
      },
    }),
    [onMove],
  )
  return (
    <Marker
      position={[position.lat, position.lng]}
      draggable
      autoPan
      eventHandlers={handlers}
      title={label}
      alt={label}
      keyboard
    />
  )
}

/**
 * "Pick on map" sheet (spec §7.3): OpenStreetMap tiles, centred on the user's
 * position (when already permitted) or Chennai. Tap to drop a pin, drag to
 * adjust, and the area name is looked up through the backend proxy.
 *
 * onPick({lat, lng, areaName: string | null, geocodeFailed: boolean})
 */
export default function MapPickerSheet({ open, onOpenChange, initial, onPick }) {
  const { t } = useTranslation('citizen')
  const [pin, setPinState] = useState(initial ?? null)
  const [locateCenter, setLocateCenter] = useState(null)
  // idle | loading | ok | failed | limited
  const [geo, setGeo] = useState(() => ({ status: initial ? 'loading' : 'idle', areaName: null }))
  const mapRef = useRef(null)
  const seqRef = useRef(0)

  const setPin = useCallback((next) => {
    setPinState(next)
    setGeo({ status: 'loading', areaName: null })
  }, [])

  // Centre on GPS if the user already allowed it (never prompt just for opening the map).
  useEffect(() => {
    if (initial) return undefined
    let cancelled = false
    geolocationGranted().then((granted) => {
      if (!granted || cancelled) return
      getCurrentPosition({ timeout: 6000, maximumAge: 60000, highAccuracy: false })
        .then((pos) => {
          if (!cancelled) setLocateCenter({ lat: pos.lat, lng: pos.lng })
        })
        .catch(() => {})
    })
    return () => {
      cancelled = true
    }
  }, [initial])

  // Reverse-geocode the pin once it settles; ignore answers for older pins.
  useEffect(() => {
    if (!pin) return undefined
    const seq = ++seqRef.current
    const timer = setTimeout(() => {
      reverseGeocode(pin.lat, pin.lng)
        .then((res) => {
          if (seq === seqRef.current) setGeo({ status: 'ok', areaName: res?.areaName || null })
        })
        .catch((err) => {
          if (seq === seqRef.current) setGeo({ status: err?.status === 429 ? 'limited' : 'failed', areaName: null })
        })
    }, GEOCODE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [pin])

  const dropAtCentre = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    const c = map.getCenter()
    setPin({ lat: c.lat, lng: c.lng })
  }, [setPin])

  const confirm = () => {
    if (!pin) return
    onPick({
      lat: pin.lat,
      lng: pin.lng,
      areaName: geo.status === 'ok' ? geo.areaName : null,
      geocodeFailed: geo.status === 'failed' || geo.status === 'limited',
    })
    onOpenChange(false)
  }

  const start = initial ?? locateCenter ?? CHENNAI
  const pinLabel = t('location.map.pinLabel')

  return (
    <Drawer open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <DrawerContent className="mx-auto max-h-[92dvh] w-full sm:max-w-2xl sm:rounded-t-2xl">
        <DrawerHeader className="pb-2 text-left md:text-left">
          <DrawerTitle>{t('location.map.title')}</DrawerTitle>
          <DrawerDescription>{t('location.map.hint')}</DrawerDescription>
        </DrawerHeader>

        <div className="px-4">
          {/* data-vaul-no-drag: panning the map must not drag the sheet closed. */}
          <div
            data-vaul-no-drag=""
            className={cn('relative h-[52dvh] min-h-64 overflow-hidden rounded-xl border', MAP_THEME_CLASSES)}
          >
            <MapContainer
              ref={mapRef}
              center={[start.lat, start.lng]}
              zoom={initial ? 17 : 13}
              className="size-full"
              scrollWheelZoom
              aria-label={t('location.map.label')}
            >
              <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
              <MapBehaviour onPick={setPin} />
              {!initial && <Recenter center={locateCenter} />}
              {pin && <DraggablePin position={pin} onMove={setPin} label={pinLabel} />}
            </MapContainer>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={dropAtCentre}
              className="absolute right-2 bottom-8 z-[500] h-11 bg-card shadow-card sm:h-9"
            >
              <Crosshair aria-hidden="true" />
              {t('location.map.dropAtCentre')}
            </Button>
          </div>

          <p className="mt-3 flex min-h-6 items-start gap-2 text-sm" aria-live="polite">
            <MapPin className="mt-0.5 size-4 shrink-0 text-primary-text" strokeWidth={1.75} aria-hidden="true" />
            {!pin ? (
              <span className="text-muted-foreground">{t('location.map.noPin')}</span>
            ) : geo.status === 'loading' ? (
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t('location.map.lookingUp')}
              </span>
            ) : geo.status === 'ok' && geo.areaName ? (
              <span className="font-medium">{geo.areaName}</span>
            ) : (
              <span className="text-muted-foreground">
                {geo.status === 'limited' ? t('location.errors.rateLimited') : t('location.map.noName')}{' '}
                <span className="font-mono text-xs">{formatCoordinates(pin)}</span>
              </span>
            )}
          </p>
        </div>

        <DrawerFooter className="flex-row justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button type="button" variant="primary" disabled={!pin} onClick={confirm}>
            {t('location.map.confirm')}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
