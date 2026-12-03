import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AlertCircle, LocateFixed, SearchX, SlidersHorizontal, X } from 'lucide-react'
import { CATEGORIES, STATUSES, URGENCIES } from '@/api/constants.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { EmptyState, PageHeader } from '@/components/ui/page'
import { errorMessage } from '@/lib/errors.js'
import { categoryLabel, departmentLabel, statusLabel, urgencyLabel } from '@/lib/labels.js'
import { cn } from '@/lib/utils'
import {
  AREA_MAX,
  DEPARTMENTS,
  RADIUS_OPTIONS,
  SORTS_ALL,
  SORTS_NEAR,
  buildListQuery,
  hasActiveFilters,
  isDateRangeInverted,
  readComplaintsView,
} from './complaints-params.js'
import { PublicComplaintCard, PublicComplaintSkeleton } from './PublicComplaintCard.jsx'
import { useNearLocation } from './use-near-location.js'
import { usePublicComplaints } from './use-public-complaints.js'

const CLEARED_FILTERS = { status: '', urgency: '', category: '', department: '', area: '', from: '', to: '' }
const AREA_DEBOUNCE_MS = 350
const SELECT_CLASS =
  'h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-9 dark:bg-input/30'

/**
 * /complaints: the public list of every complaint, with two tabs.
 * All lists the whole city. Near me lists complaints within a radius of the
 * citizen's location (asked for only when they tap the button, never sent back
 * in the URL). View state lives in the URL, so a view survives reload and can
 * be shared (complaints-params.js explains the parameters).
 */
export default function ComplaintsPage() {
  const { t } = useTranslation('citizen')
  const [params, setParams] = useSearchParams()
  const view = useMemo(() => readComplaintsView(params), [params])
  const near = useNearLocation(view.tab === 'near')
  const query = buildListQuery(view, near.coords)
  const list = usePublicComplaints(query)

  const patch = useCallback(
    (changes, options) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        for (const [key, value] of Object.entries(changes)) {
          if (value === '' || value === null || value === undefined) next.delete(key)
          else next.set(key, String(value))
        }
        return next
      }, options),
    [setParams],
  )

  const commitArea = useCallback((value) => patch({ area: value }, { replace: true }), [patch])

  const { tab, sort, radius, filters } = view
  const sortOptions = tab === 'near' ? SORTS_NEAR : SORTS_ALL
  const inverted = isDateRangeInverted(filters)
  const filtered = hasActiveFilters(filters)
  const activeCount = Object.values(filters).filter(Boolean).length

  return (
    <div className="grid gap-6">
      <PageHeader title={t('complaintsPage.title')} description={t('complaintsPage.lead')} />

      <div role="group" aria-label={t('complaintsPage.tabs.label')} className="flex gap-1.5">
        {['all', 'near'].map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => patch({ tab: id === 'all' ? '' : 'near' })}
            className={cn(
              'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors sm:min-h-9',
              tab === id
                ? 'border-transparent bg-primary-soft text-primary-text'
                : 'bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {t(`complaintsPage.tabs.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'near' ? (
        <NearPanel near={near} radius={radius} onRadius={(km) => patch({ radius: km })} />
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" aria-haspopup="dialog">
              <SlidersHorizontal aria-hidden="true" />
              {t('complaintsPage.filters.button')}
              {activeCount > 0 ? (
                <span className="ml-1 grid min-w-5 place-items-center rounded-full bg-primary-soft px-1.5 text-xs font-semibold text-primary-text">
                  {activeCount}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label={t('complaintsPage.filters.label')}
            className="w-[min(24rem,calc(100vw-2rem))] p-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <FilterSelect
                id="cp-status"
                label={t('complaintsPage.filters.status')}
                value={filters.status}
                onChange={(v) => patch({ status: v })}
                options={STATUSES}
                render={(v) => statusLabel(t, v)}
                anyLabel={t('complaintsPage.filters.any')}
              />
              <FilterSelect
                id="cp-urgency"
                label={t('complaintsPage.filters.urgency')}
                value={filters.urgency}
                onChange={(v) => patch({ urgency: v })}
                options={URGENCIES}
                render={(v) => urgencyLabel(t, v)}
                anyLabel={t('complaintsPage.filters.any')}
              />
              <FilterSelect
                id="cp-category"
                label={t('complaintsPage.filters.category')}
                value={filters.category}
                onChange={(v) => patch({ category: v })}
                options={CATEGORIES}
                render={(v) => categoryLabel(t, v)}
                anyLabel={t('complaintsPage.filters.any')}
              />
              <FilterSelect
                id="cp-department"
                label={t('complaintsPage.filters.department')}
                value={filters.department}
                onChange={(v) => patch({ department: v })}
                options={DEPARTMENTS}
                render={(v) => departmentLabel(t, v)}
                anyLabel={t('complaintsPage.filters.any')}
              />
              <div className="col-span-2 grid gap-1.5">
                <label htmlFor="cp-area" className="text-xs font-medium text-muted-foreground">
                  {t('complaintsPage.filters.area')}
                </label>
                <AreaField
                  value={filters.area}
                  placeholder={t('complaintsPage.filters.areaPlaceholder')}
                  onCommit={commitArea}
                />
              </div>
              <DateField id="cp-from" label={t('complaintsPage.filters.from')} value={filters.from} onChange={(v) => patch({ from: v })} />
              <DateField id="cp-to" label={t('complaintsPage.filters.to')} value={filters.to} onChange={(v) => patch({ to: v })} />
            </div>
            {filtered ? (
              <div className="mt-3 flex justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => patch(CLEARED_FILTERS)}>
                  <X aria-hidden="true" />
                  {t('complaintsPage.filters.clear')}
                </Button>
              </div>
            ) : null}
          </PopoverContent>
        </Popover>
        <div className="w-full sm:w-64">
          <FilterSelect
            id="cp-sort"
            label={t('complaintsPage.filters.sort')}
            value={sort}
            onChange={(v) => patch({ sort: v })}
            options={sortOptions}
            render={(v) => t(`complaintsPage.sort.${v}`)}
          />
        </div>
      </div>

      <section aria-live="polite" aria-busy={list.status === 'loading'} className="grid gap-3">
        {inverted ? (
          <p role="alert" className="text-sm text-destructive">
            {t('complaintsPage.invalidRange')}
          </p>
        ) : null}

        {!query && !inverted ? (
          <p className="text-sm text-muted-foreground">{t('complaintsPage.near.needsLocation')}</p>
        ) : null}

        {query && !inverted && (list.status === 'loading' || list.status === 'idle') ? (
          <>
            <span className="sr-only">{t('actions.loading', { ns: 'common' })}</span>
            {[0, 1, 2, 3].map((i) => (
              <PublicComplaintSkeleton key={i} />
            ))}
          </>
        ) : null}

        {query && list.status === 'error' ? (
          <EmptyState
            icon={AlertCircle}
            title={t('complaintsPage.error')}
            description={errorMessage(list.error)}
            action={
              <Button type="button" variant="soft" onClick={() => list.reload()}>
                {t('actions.retry', { ns: 'common' })}
              </Button>
            }
          />
        ) : null}

        {query && list.status === 'success' ? (
          <>
            <p className="text-sm text-muted-foreground">{t('complaintsPage.count', { count: list.total })}</p>
            {list.items.length === 0 ? (
              <EmptyState
                icon={SearchX}
                title={
                  tab === 'near'
                    ? t('complaintsPage.empty.nearTitle')
                    : filtered
                      ? t('complaintsPage.empty.filteredTitle')
                      : t('complaintsPage.empty.title')
                }
                description={
                  tab === 'near'
                    ? t('complaintsPage.empty.nearBody', { km: radius })
                    : filtered
                      ? t('complaintsPage.empty.filteredBody')
                      : t('complaintsPage.empty.body')
                }
              />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {list.items.map((complaint) => (
                  <li key={complaint.ticketId}>
                    <PublicComplaintCard complaint={complaint} near={tab === 'near'} />
                  </li>
                ))}
              </ul>
            )}
            {list.hasMore ? (
              <div className="grid justify-items-center gap-2">
                <Button type="button" variant="soft" onClick={list.loadMore} disabled={list.loadingMore}>
                  {list.loadingMore ? t('complaintsPage.loadingMore') : t('complaintsPage.loadMore')}
                </Button>
                {list.moreError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {t('complaintsPage.moreError')}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  )
}

/** The Near me controls: location state, the ask button, and the radius. */
function NearPanel({ near, radius, onRadius }) {
  const { t } = useTranslation('citizen')
  const ready = near.status === 'ready'

  return (
    <section aria-label={t('complaintsPage.near.label')} className="grid gap-3 rounded-xl border bg-card p-4">
      {ready ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground/90">{t('complaintsPage.near.ready', { km: radius })}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="cp-radius" className="text-sm text-muted-foreground">
              {t('complaintsPage.filters.radius')}
            </label>
            <select
              id="cp-radius"
              value={radius}
              onChange={(event) => onRadius(Number(event.target.value))}
              className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
            >
              {RADIUS_OPTIONS.map((km) => (
                <option key={km} value={km}>
                  {t('complaintsPage.radius.option', { km })}
                </option>
              ))}
            </select>
            <Button type="button" variant="ghost" size="sm" onClick={() => near.locate()}>
              <LocateFixed aria-hidden="true" />
              {t('complaintsPage.near.change')}
            </Button>
          </div>
        </div>
      ) : near.status === 'locating' ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('location.gps.locating')}
        </p>
      ) : near.status === 'denied' || near.status === 'failed' ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="alert" className="text-sm text-destructive">
            {t(`location.gps.${near.reason || 'unavailable'}`)}
          </p>
          <Button type="button" variant="soft" onClick={() => near.locate()}>
            {t('complaintsPage.near.retry')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{t('complaintsPage.near.prompt')}</p>
          <Button type="button" variant="soft" onClick={() => near.locate()}>
            <LocateFixed aria-hidden="true" />
            {t('complaintsPage.near.locate')}
          </Button>
        </div>
      )}
    </section>
  )
}

function FilterSelect({ id, label, value, onChange, options, render, anyLabel }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={SELECT_CLASS}>
        {anyLabel !== undefined ? <option value="">{anyLabel}</option> : null}
        {options.map((option) => (
          <option key={option} value={option}>
            {render(option)}
          </option>
        ))}
      </select>
    </div>
  )
}

function DateField({ id, label, value, onChange }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Input id={id} type="date" value={value} onChange={(event) => onChange(event.target.value)} className="h-11 sm:h-9" />
    </div>
  )
}

/**
 * The area text box. Typing is debounced so a keystroke does not start a
 * request; the URL (and so the list) updates once the typing pauses.
 */
function AreaField({ value, placeholder, onCommit }) {
  const [draft, setDraft] = useState(value)
  const [synced, setSynced] = useState(value)

  // Follow the URL when it changes from outside (Clear filters, Back). Adjusted
  // during render, not in an effect, so there is no extra render pass.
  if (value !== synced) {
    setSynced(value)
    setDraft(value)
  }

  useEffect(() => {
    const next = draft.trim().slice(0, AREA_MAX)
    if (next === value) return undefined
    const id = setTimeout(() => onCommit(next), AREA_DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [draft, value, onCommit])

  return (
    <Input
      id="cp-area"
      type="search"
      value={draft}
      maxLength={AREA_MAX}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      className="h-11 sm:h-9"
    />
  )
}
