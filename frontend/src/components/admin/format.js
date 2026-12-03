// Small pure helpers shared by the admin components.

// An ISO timestamp with no zone (e.g. a naive UTC datetime serialized by
// FastAPI/pymongo) would otherwise be parsed as local time. Treat it as UTC.
const ZONELESS_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

export function parseDate(value) {
  if (!value) return null
  const input = typeof value === 'string' && ZONELESS_ISO.test(value) ? `${value}Z` : value
  const date = new Date(input)
  return Number.isNaN(date.getTime()) ? null : date
}

/** @returns {{date: string, time: string, full: string} | null} */
export function formatDateParts(value) {
  const d = parseDate(value)
  if (!d) return null
  return {
    date: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
    full: d.toLocaleString(),
  }
}

/** hh:mm:ss (24h) for the "Last updated" stamp. */
export function formatClock(date) {
  if (!date) return '--:--:--'
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

/** 'In Progress' -> 'in-progress', used for CSS modifier classes. */
export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

export function percent(part, whole) {
  if (!whole) return 0
  return Math.round((part / whole) * 100)
}
