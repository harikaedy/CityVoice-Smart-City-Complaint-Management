import { useTranslation } from 'react-i18next'
import { MapContainer, Marker, TileLayer } from 'react-leaflet'
import { cn } from '@/lib/utils'
import { MAP_THEME_CLASSES, OSM_ATTRIBUTION, OSM_TILE_URL } from './leaflet-setup.js'

/**
 * Small, non-interactive map of a complaint's pin (detail view, spec §7.2).
 * Lazily loaded; never used on public share pages.
 */
export default function MiniMap({ coordinates, className }) {
  const { t } = useTranslation('citizen')
  if (!coordinates) return null
  const center = [coordinates.lat, coordinates.lng]

  return (
    <figure
      aria-label={t('detail.mapLabel')}
      className={cn('m-0 h-48 overflow-hidden rounded-xl border sm:h-56', MAP_THEME_CLASSES, className)}
    >
      <MapContainer
        center={center}
        zoom={16}
        className="size-full"
        dragging={false}
        zoomControl={false}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        touchZoom={false}
        boxZoom={false}
        keyboard={false}
      >
        <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
        <Marker position={center} interactive={false} keyboard={false} />
      </MapContainer>
    </figure>
  )
}
