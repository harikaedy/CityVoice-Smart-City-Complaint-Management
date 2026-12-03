import { CATEGORIES, STATUSES, URGENCIES } from '@/api/constants.js'
import { DEPARTMENT_KEYS } from '@/lib/labels.js'

/**
 * /complaints view state lives in the URL so a view can be shared and survives
 * a reload: ?tab=all|near&status=&urgency=&category=&department=&area=&from=&to=&sort=&radius=
 * Coordinates are deliberately NOT in the URL (a shared link would leak a location).
 */

export const TABS = ['all', 'near']
export const RADIUS_OPTIONS = [1, 2, 5, 10]
export const DEFAULT_RADIUS = 2
export const AREA_MAX = 100
export const DEPARTMENTS = Object.keys(DEPARTMENT_KEYS)

export const SORTS_ALL = ['newest', 'oldest', 'urgency', 'status']
export const SORTS_NEAR = [...SORTS_ALL, 'distance']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const pick = (value, allowed) => (allowed.includes(value) ? value : '')
const pickDate = (value) => (DATE_RE.test(value) ? value : '')

export const sortDefault = (tab) => (tab === 'near' ? 'distance' : 'newest')

/**
 * Parse the search params into a typed view. Unknown or out-of-range values fall
 * back to the defaults, so a hand-edited URL never sends a bad filter to the API.
 * @returns {{tab: 'all'|'near', sort: string, radius: number,
 *   filters: {status: string, urgency: string, category: string, department: string,
 *             area: string, from: string, to: string}}}
 */
export function readComplaintsView(params) {
  const tab = params.get('tab') === 'near' ? 'near' : 'all'
  const sort = pick(params.get('sort') ?? '', tab === 'near' ? SORTS_NEAR : SORTS_ALL) || sortDefault(tab)
  const radius = Number(params.get('radius'))
  return {
    tab,
    sort,
    radius: RADIUS_OPTIONS.includes(radius) ? radius : DEFAULT_RADIUS,
    filters: {
      status: pick(params.get('status') ?? '', STATUSES),
      urgency: pick(params.get('urgency') ?? '', URGENCIES),
      category: pick(params.get('category') ?? '', CATEGORIES),
      department: pick(params.get('department') ?? '', DEPARTMENTS),
      area: (params.get('area') ?? '').trim().slice(0, AREA_MAX),
      from: pickDate(params.get('from') ?? ''),
      to: pickDate(params.get('to') ?? ''),
    },
  }
}

/** True when the filter fields (not tab, sort or radius) narrow the list. */
export function hasActiveFilters(filters) {
  return Object.values(filters).some(Boolean)
}

/** Both dates set and inverted. The list is not requested until they're fixed. */
export function isDateRangeInverted(filters) {
  return Boolean(filters.from && filters.to && filters.from > filters.to)
}

/**
 * The GET /public/complaints query for the view, or null when nothing should load
 * yet (Near tab without a location, or an inverted date range).
 * @param {ReturnType<typeof readComplaintsView>} view
 * @param {{lat: number, lng: number} | null} coords
 */
export function buildListQuery(view, coords) {
  const { tab, sort, radius, filters } = view
  if (isDateRangeInverted(filters)) return null
  if (tab === 'near' && !coords) return null
  const query = {
    status: filters.status || undefined,
    urgency: filters.urgency || undefined,
    category: filters.category || undefined,
    department: filters.department || undefined,
    area: filters.area || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    sort,
  }
  if (tab === 'near') {
    query.lat = coords.lat
    query.lng = coords.lng
    query.radiusKm = radius
  }
  return query
}
