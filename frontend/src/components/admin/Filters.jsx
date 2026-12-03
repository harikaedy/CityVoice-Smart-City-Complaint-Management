import { useId } from 'react'
import { CATEGORIES, STATUSES, URGENCIES } from '../../api/constants.js'
import './admin.css'
import './Filters.css'

const FIELDS = [
  { key: 'status', label: 'Status', allLabel: 'All statuses', options: STATUSES },
  { key: 'urgency', label: 'Urgency', allLabel: 'All urgencies', options: URGENCIES },
  { key: 'category', label: 'Category', allLabel: 'All categories', options: CATEGORIES },
]

export function Filters({ filters, onChange, onClear }) {
  const baseId = useId()
  const activeCount = FIELDS.filter(({ key }) => filters[key]).length

  return (
    <div className="adm-filters" role="search" aria-label="Filter complaints">
      {FIELDS.map(({ key, label, allLabel, options: known }) => {
        const id = `${baseId}-${key}`
        // A value set from a chart click may not be in the static list.
        const options =
          filters[key] && !known.includes(filters[key]) ? [...known, filters[key]] : known
        return (
          <div className="adm-filters__field" key={key}>
            <label className="adm-filters__label" htmlFor={id}>
              {label}
            </label>
            <select
              id={id}
              className={`adm-filters__select${filters[key] ? ' is-active' : ''}`}
              value={filters[key]}
              onChange={(e) => onChange(key, e.target.value)}
            >
              <option value="">{allLabel}</option>
              {options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )
      })}
      <button
        type="button"
        className="adm-btn adm-btn--link adm-filters__clear"
        disabled={activeCount === 0}
        onClick={onClear}
      >
        Clear filters{activeCount > 0 ? ` (${activeCount})` : ''}
      </button>
    </div>
  )
}
