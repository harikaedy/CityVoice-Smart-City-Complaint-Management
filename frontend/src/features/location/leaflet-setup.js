// Imported only from the lazily loaded map chunks (MapPickerSheet, MiniMap),
// so Leaflet and its CSS never land in the citizen first-load bundle.
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import iconUrl from 'leaflet/dist/images/marker-icon.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'

// Leaflet guesses its marker image paths from the CSS URL, which breaks under a
// bundler; point the default icon at the files Vite emitted instead.
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({ iconRetinaUrl, iconUrl, shadowUrl })

export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'

/** Required by the OSM tile usage policy. */
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'

/*
 * Theme-aware tiles without new colours: the dark theme inverts the tile pane
 * (hue-rotated back so water stays blue). Markers and controls are untouched.
 */
export const MAP_THEME_CLASSES =
  'isolate [&_.leaflet-container]:bg-muted [&_.leaflet-container]:font-sans dark:[&_.leaflet-tile-pane]:[filter:invert(1)_hue-rotate(180deg)_brightness(0.95)_contrast(0.9)]'

export { L }
