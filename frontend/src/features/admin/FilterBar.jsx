import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Search, X } from 'lucide-react'
import { CATEGORIES, STATUSES, URGENCIES } from '@/api/constants.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { categoryLabel, statusLabel, urgencyLabel } from '@/lib/labels.js'
import { cn } from '@/lib/utils'
import { SORTS } from './use-workspace-params.js'

const SEARCH_DEBOUNCE_MS = 350

const SELECT_CLASS =
  'h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-9 dark:bg-input/30'

const SORT_KEYS = { newest: 'filters.sortNewest', oldest: 'filters.sortOldest', urgency: 'filters.sortUrgency' }

function FilterSelect({ label, value, onChange, children, className }) {
  const id = useId()
  return (
    <div className={cn('grid min-w-0 gap-1', className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={SELECT_CLASS}>
        {children}
      </select>
    </div>
  )
}

/** Debounced search box; the URL `q` is the source of truth. */
function SearchBox({ value, onCommit }) {
  const { t } = useTranslation('official')
  const id = useId()
  const [text, setText] = useState(value)
  const pushed = useRef(value)

  // Back/forward or "Clear filters" changed the URL: show it.
  useEffect(() => {
    if (value !== pushed.current) {
      pushed.current = value
      setText(value)
    }
  }, [value])

  useEffect(() => {
    const next = text.trim()
    if (next === pushed.current) return undefined
    const timer = setTimeout(() => {
      pushed.current = next
      onCommit(next)
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, onCommit])

  const commitNow = (next) => {
    pushed.current = next
    onCommit(next)
  }

  return (
    <div className="grid min-w-0 gap-1 sm:col-span-2 lg:col-span-1 lg:min-w-64 lg:flex-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {t('filters.search')}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <Input
          id={id}
          type="search"
          value={text}
          maxLength={100}
          enterKeyHint="search"
          autoComplete="off"
          placeholder={t('filters.searchPlaceholder')}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitNow(text.trim())
            if (event.key === 'Escape' && text) {
              event.stopPropagation()
              setText('')
              commitNow('')
            }
          }}
          className="h-11 pr-10 pl-9 sm:h-9 [&::-webkit-search-cancel-button]:hidden"
        />
        {text ? (
          <button
            type="button"
            onClick={() => {
              setText('')
              commitNow('')
            }}
            aria-label={t('filters.clearSearch')}
            className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:size-7"
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** status · urgency · category · search · sort, all stored in the URL. */
export function FilterBar({ filters, hasFilters, onFilter, onSearch, onClear }) {
  const { t } = useTranslation('official')

  return (
    <div
      role="search"
      aria-label={t('filters.label')}
      className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4 lg:flex lg:flex-wrap"
    >
      <SearchBox value={filters.q} onCommit={onSearch} />
      <FilterSelect label={t('filters.status')} value={filters.status} onChange={(v) => onFilter('status', v)} className="lg:w-40">
        <option value="">{t('filters.allStatuses')}</option>
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {statusLabel(t, status)}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect label={t('filters.urgency')} value={filters.urgency} onChange={(v) => onFilter('urgency', v)} className="lg:w-36">
        <option value="">{t('filters.allUrgencies')}</option>
        {URGENCIES.map((urgency) => (
          <option key={urgency} value={urgency}>
            {urgencyLabel(t, urgency)}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect
        label={t('filters.category')}
        value={filters.category}
        onChange={(v) => onFilter('category', v)}
        className="lg:w-48"
      >
        <option value="">{t('filters.allCategories')}</option>
        {CATEGORIES.map((category) => (
          <option key={category} value={category}>
            {categoryLabel(t, category)}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect label={t('filters.sort')} value={filters.sort} onChange={(v) => onFilter('sort', v)} className="lg:w-44">
        {SORTS.map((sort) => (
          <option key={sort} value={sort}>
            {t(SORT_KEYS[sort])}
          </option>
        ))}
      </FilterSelect>
      {hasFilters ? (
        <Button type="button" variant="ghost" onClick={onClear} className="col-span-2 justify-self-start sm:col-span-1">
          <X aria-hidden="true" />
          {t('filters.clear')}
        </Button>
      ) : null}
    </div>
  )
}
