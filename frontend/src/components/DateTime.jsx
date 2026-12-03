// Backend datetimes may arrive without a timezone suffix; treat those as UTC.
export function parseDate(value) {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const str = String(value)
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(str)
  const d = new Date(/^\d{4}-\d{2}-\d{2}T/.test(str) && !hasZone ? `${str}Z` : str)
  return Number.isNaN(d.getTime()) ? null : d
}

const FORMATS = {
  datetime: { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' },
  date: { day: 'numeric', month: 'short', year: 'numeric' },
}

/** Renders a <time> element in the viewer's locale; shows a dash for missing/invalid values. */
export function DateTime({ value, format = 'datetime' }) {
  const d = parseDate(value)
  if (!d) return <span className="muted">—</span>
  return (
    <time dateTime={d.toISOString()}>
      {d.toLocaleString('en-IN', FORMATS[format] ?? FORMATS.datetime)}
    </time>
  )
}
