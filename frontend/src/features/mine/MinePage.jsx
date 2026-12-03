import { Suspense, useDeferredValue, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, FilePlus2, Inbox, Search, SearchX, X } from 'lucide-react'
import { listMyComplaints } from '@/api/client.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EmptyState, PageHeader } from '@/components/ui/page'
import { errorMessage } from '@/lib/errors.js'
import { formatNumber } from '@/lib/format.js'
import { categoryLabel, departmentLabel, statusLabel } from '@/lib/labels.js'
import { cn } from '@/lib/utils'
import { useResource } from '@/features/complaint/use-resource.js'
import { ComplaintCard, ComplaintCardSkeleton } from './ComplaintCard.jsx'

const SignInCard = lazyWithRetry(() =>
  import('@/components/auth/SignInCard.jsx').then((m) => ({ default: m.SignInCard })),
)

// The backend's max page size; a citizen's own complaints are few (spec §11).
const MINE_LIMIT = 100

const FILTERS = [
  { id: 'all', label: 'mine.filters.all', status: undefined },
  { id: 'open', label: 'mine.filters.open', status: 'Open' },
  { id: 'resolved', label: 'mine.filters.resolved', status: 'Resolved' },
]

function matches(complaint, needle, t) {
  if (!needle) return true
  const haystack = [
    complaint.ticketId,
    complaint.aiSummary,
    complaint.description,
    complaint.location,
    complaint.category,
    categoryLabel(t, complaint.category),
    departmentLabel(t, complaint.department),
    statusLabel(t, complaint.status),
  ]
    .filter(Boolean)
    .join(' \n ')
    .toLowerCase()
  return needle
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

function MineList({ userId }) {
  const { t, i18n } = useTranslation('citizen')
  const [params, setParams] = useSearchParams()
  const filterId = FILTERS.some((f) => f.id === params.get('status')) ? params.get('status') : 'all'
  const filter = FILTERS.find((f) => f.id === filterId)
  const query = params.get('q') ?? ''
  const deferredQuery = useDeferredValue(query)

  const list = useResource(`mine:${userId}:${filterId}`, () =>
    listMyComplaints({ status: filter.status, limit: MINE_LIMIT }),
  )
  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const visible = useMemo(() => items.filter((c) => matches(c, deferredQuery.trim(), t)), [items, deferredQuery, t])

  const setFilter = (id) => {
    const next = new URLSearchParams(params)
    if (id === 'all') next.delete('status')
    else next.set('status', id)
    setParams(next) // a history entry: back/forward moves between filters
  }

  const setQuery = (value) => {
    const next = new URLSearchParams(params)
    if (value) next.set('q', value)
    else next.delete('q')
    setParams(next, { replace: true })
  }

  const loading = list.status === 'loading' || list.status === 'idle'

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label={t('mine.filters.label')} className="flex gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filterId === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors sm:min-h-9',
                filterId === f.id
                  ? 'border-transparent bg-primary-soft text-primary-text'
                  : 'bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {t(f.label)}
            </button>
          ))}
        </div>
        <div className="relative sm:w-72">
          <label htmlFor="mine-search" className="sr-only">
            {t('mine.search.label')}
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Input
            id="mine-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('mine.search.placeholder')}
            className="h-11 pr-10 pl-9 sm:h-9"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('mine.search.clear')}
              className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div aria-live="polite" aria-busy={loading} className="grid gap-3">
        {loading ? (
          <>
            <span className="sr-only">{t('actions.loading', { ns: 'common' })}</span>
            {[0, 1, 2].map((i) => (
              <ComplaintCardSkeleton key={i} />
            ))}
          </>
        ) : list.status === 'error' ? (
          <EmptyState
            icon={AlertCircle}
            title={t('mine.error')}
            description={errorMessage(list.error)}
            action={
              <Button type="button" variant="soft" onClick={() => list.reload()}>
                {t('actions.retry', { ns: 'common' })}
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={filterId === 'all' ? t('mine.empty.title') : t('mine.empty.filteredTitle')}
            description={filterId === 'all' ? t('mine.empty.body') : t('mine.empty.filteredBody')}
            action={
              <Button asChild variant="primary">
                <Link to="/report">
                  <FilePlus2 aria-hidden="true" />
                  {t('mine.empty.action')}
                </Link>
              </Button>
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={t('mine.search.noResults', { query })}
            description={t('mine.search.noResultsHint')}
            action={
              <Button type="button" variant="soft" onClick={() => setQuery('')}>
                {t('mine.search.clear')}
              </Button>
            }
          />
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {t('mine.count', {
                count: visible.length,
                n: formatNumber(visible.length, i18n.language),
              })}
              {list.data?.total > items.length &&
                ` · ${t('mine.truncated', { n: formatNumber(items.length, i18n.language) })}`}
            </p>
            <ul className="grid gap-3 md:grid-cols-2">
              {visible.map((complaint) => (
                <li key={complaint.ticketId}>
                  <ComplaintCard complaint={complaint} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

/** /mine — the citizen's complaints with filters and search (spec §7.2). */
export default function MinePage() {
  const { t } = useTranslation('citizen')
  const { user, status } = useAuth()

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t('mine.title')}
        description={t('mine.lead')}
        actions={
          user ? (
            <Button asChild variant="primary" className="hidden sm:inline-flex">
              <Link to="/report">
                <FilePlus2 aria-hidden="true" />
                {t('mine.newReport')}
              </Link>
            </Button>
          ) : null
        }
      />
      {status === 'loading' ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <ComplaintCardSkeleton key={i} />
          ))}
        </div>
      ) : user ? (
        <MineList userId={user.id} />
      ) : (
        <Suspense fallback={<div className="shimmer mx-auto h-56 w-full max-w-md rounded-xl" aria-hidden="true" />}>
          <SignInCard title={t('mine.signIn.title')} body={t('mine.signIn.body')} />
        </Suspense>
      )}
    </div>
  )
}
