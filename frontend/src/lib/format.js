import { INTL_LOCALE, currentLanguage } from '@/i18n/index.js'

/**
 * Locale-aware formatting with Intl (spec §9): en-IN / ta-IN.
 * Pass `lng` (i18n.language) from a component so it re-renders on switch;
 * it defaults to the current language.
 */

const localeFor = (lng) => INTL_LOCALE[lng === 'ta' ? 'ta' : lng === 'en' ? 'en' : currentLanguage()]

const toDate = (value) => (value instanceof Date ? value : new Date(value))

const UNITS = [
  ['year', 60 * 60 * 24 * 365],
  ['month', 60 * 60 * 24 * 30],
  ['week', 60 * 60 * 24 * 7],
  ['day', 60 * 60 * 24],
  ['hour', 60 * 60],
  ['minute', 60],
]

/** "3 days ago" / "3 நாட்களுக்கு முன்". Under a minute: "now". */
export function formatRelative(value, lng) {
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.round((date.getTime() - Date.now()) / 1000)
  const abs = Math.abs(seconds)
  const rtf = new Intl.RelativeTimeFormat(localeFor(lng), { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (abs >= size) return rtf.format(Math.round(seconds / size), unit)
  }
  return rtf.format(0, 'second')
}

/** "3 Dec 2026, 4:05 pm" */
export function formatDateTime(value, lng, options) {
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(localeFor(lng), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...options,
  }).format(date)
}

/** "3 Dec 2026" */
export function formatDate(value, lng, options) {
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(localeFor(lng), { day: 'numeric', month: 'short', year: 'numeric', ...options }).format(
    date,
  )
}

/** Grouped Indian-style numbers: 1,23,456 */
export function formatNumber(value, lng, options) {
  if (typeof value !== 'number' || Number.isNaN(value)) return ''
  return new Intl.NumberFormat(localeFor(lng), options).format(value)
}
