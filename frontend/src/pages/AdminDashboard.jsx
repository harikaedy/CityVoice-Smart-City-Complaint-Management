import { useCallback, useEffect, useRef, useState } from 'react'
import { getStats, listComplaints, updateStatus } from '../api/client.js'
import { PAGE_SIZE } from '../api/constants.js'
import { ErrorBoundary } from '../components/ErrorBoundary.jsx'
import { CategoryChart } from '../components/admin/CategoryChart.jsx'
import { ComplaintTable } from '../components/admin/ComplaintTable.jsx'
import { Filters } from '../components/admin/Filters.jsx'
import { formatClock, parseDate } from '../components/admin/format.js'
import { RefreshIcon } from '../components/admin/Icons.jsx'
import { KpiRow } from '../components/admin/KpiRow.jsx'
import { Pagination } from '../components/admin/Pagination.jsx'
import { StatusChart } from '../components/admin/StatusChart.jsx'
import { Toast } from '../components/admin/Toast.jsx'
import '../styles/tokens.css'
import '../components/admin/admin.css'
import './AdminDashboard.css'

const REFRESH_MS = 10_000
const FRESH_HIGHLIGHT_MS = 6_000
const TOAST_MS = 6_000
const EMPTY_FILTERS = { status: '', urgency: '', category: '' }

const errorMessage = (err, fallback) => (err && err.message) || fallback

const replaceItem = (items, ticketId, update) =>
  items.map((c) => (c.ticketId === ticketId ? update(c) : c))

export default function AdminDashboard() {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [offset, setOffset] = useState(0)

  const [list, setList] = useState({ items: [], total: 0 })
  const [listStatus, setListStatus] = useState('loading') // 'loading' | 'ready' | 'error'
  const [listError, setListError] = useState(null)

  const [stats, setStats] = useState(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState(null)

  const [lastUpdated, setLastUpdated] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [pendingIds, setPendingIds] = useState(() => new Set())
  const [freshIds, setFreshIds] = useState(() => new Set())
  const [toast, setToast] = useState(null) // { id, message }

  // Sequence numbers: a response is applied only if it is still the latest
  // request, so slow/stale responses never overwrite newer state.
  const listSeq = useRef(0)
  const statsSeq = useRef(0)
  // Ticket IDs seen for the current query, used to flag newly arrived rows.
  const seenRef = useRef({ key: null, ids: new Set(), newest: 0 })
  const refreshCount = useRef(0)

  const hasFilters = Boolean(filters.status || filters.urgency || filters.category)
  const isUpdating = pendingIds.size > 0

  const showToast = useCallback((message) => {
    setToast({ id: Date.now(), message })
  }, [])

  // ---------- Data loading ----------
  const loadList = useCallback(
    async ({ silent = false } = {}) => {
      const seq = ++listSeq.current
      const queryKey = JSON.stringify([filters, offset])
      if (!silent) setListStatus('loading')
      try {
        const data = await listComplaints({ ...filters, limit: PAGE_SIZE, offset })
        if (seq !== listSeq.current) return false
        const items = Array.isArray(data?.items) ? data.items : []
        const total = Number(data?.total) || 0

        // The current page emptied out (e.g. rows moved out of a status
        // filter): step back to the last page that has rows. Changing the
        // offset re-runs the load effect.
        const lastPageOffset = total > 0 ? Math.floor((total - 1) / PAGE_SIZE) * PAGE_SIZE : 0
        if (items.length === 0 && offset > 0 && lastPageOffset < offset) {
          setOffset(lastPageOffset)
          return false
        }

        // Flag rows that are genuinely new (created after anything we had seen
        // for this query), not rows that merely shifted in from another page.
        const seen = seenRef.current
        const newestOf = (rows) =>
          rows.reduce((max, c) => Math.max(max, parseDate(c.createdAt)?.getTime() ?? 0), 0)
        if (silent && seen.key === queryKey && seen.newest > 0) {
          const arrived = items
            .filter((c) => !seen.ids.has(c.ticketId))
            .filter((c) => (parseDate(c.createdAt)?.getTime() ?? 0) > seen.newest)
            .map((c) => c.ticketId)
          if (arrived.length > 0) setFreshIds(new Set(arrived))
        }
        seenRef.current = {
          key: queryKey,
          ids: new Set(items.map((c) => c.ticketId)),
          newest: Math.max(seen.key === queryKey ? seen.newest : 0, newestOf(items)),
        }

        setList({ items, total })
        setListStatus('ready')
        setListError(null)
        setLastUpdated(new Date())
        return true
      } catch (err) {
        if (seq !== listSeq.current) return false
        setListError(errorMessage(err, 'Could not load complaints.'))
        // A failed background refresh keeps the rows already on screen.
        setListStatus((prev) => (silent && prev === 'ready' ? 'ready' : 'error'))
        return false
      }
    },
    [filters, offset],
  )

  const loadStats = useCallback(async () => {
    const seq = ++statsSeq.current
    try {
      const data = await getStats()
      if (seq !== statsSeq.current) return false
      setStats(data ?? null)
      setStatsError(null)
      return true
    } catch (err) {
      if (seq !== statsSeq.current) return false
      setStatsError(errorMessage(err, 'Could not load stats.'))
      return false
    } finally {
      if (seq === statsSeq.current) setStatsLoading(false)
    }
  }, [])

  const refreshAll = useCallback(
    async ({ silent = true } = {}) => {
      refreshCount.current += 1
      setRefreshing(true)
      try {
        await Promise.all([loadList({ silent }), loadStats()])
      } finally {
        refreshCount.current -= 1
        if (refreshCount.current === 0) setRefreshing(false)
      }
    },
    [loadList, loadStats],
  )

  // Table: (re)load whenever filters or page change.
  useEffect(() => {
    loadList()
  }, [loadList])

  // Stats: load once on mount; refreshed by the interval and after updates.
  useEffect(() => {
    loadStats()
  }, [loadStats])

  // Auto-refresh every 10 s, paused while a status update is in flight.
  // A ref keeps the interval stable across filter/page changes.
  const refreshRef = useRef(refreshAll)
  useEffect(() => {
    refreshRef.current = refreshAll
  }, [refreshAll])

  useEffect(() => {
    if (isUpdating) return undefined
    const timer = setInterval(() => {
      refreshRef.current({ silent: true })
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [isUpdating])

  // Clear the "just arrived" highlight after a few seconds.
  useEffect(() => {
    if (freshIds.size === 0) return undefined
    const timer = setTimeout(() => setFreshIds(new Set()), FRESH_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [freshIds])

  // Auto-dismiss the toast.
  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  // ---------- Filters & paging ----------
  const handleFilterChange = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setOffset(0)
  }, [])

  const handleToggleFilter = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, [key]: prev[key] === value ? '' : value }))
    setOffset(0)
  }, [])

  const handleClearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS)
    setOffset(0)
  }, [])

  // ---------- Inline status change (optimistic) ----------
  const handleStatusChange = useCallback(
    async (complaint, nextStatus) => {
      const { ticketId, status: prevStatus } = complaint
      if (!ticketId || nextStatus === prevStatus) return

      // Invalidate any in-flight background list refresh so it can't
      // overwrite the optimistic row with pre-update data.
      listSeq.current += 1
      setPendingIds((prev) => new Set(prev).add(ticketId))
      setList((prev) => ({
        ...prev,
        items: replaceItem(prev.items, ticketId, (c) => ({ ...c, status: nextStatus })),
      }))

      try {
        const updated = await updateStatus(ticketId, nextStatus)
        if (updated && updated.ticketId === ticketId) {
          setList((prev) => ({
            ...prev,
            items: replaceItem(prev.items, ticketId, (c) => ({ ...c, ...updated })),
          }))
        }
      } catch (err) {
        setList((prev) => ({
          ...prev,
          items: replaceItem(prev.items, ticketId, (c) =>
            c.status === nextStatus ? { ...c, status: prevStatus } : c,
          ),
        }))
        if (err?.status === 409) {
          showToast("That status change isn't allowed.")
          // Server state differs from ours; resync the table.
          loadList({ silent: true })
        } else if (err?.status === 404) {
          showToast(`Complaint ${ticketId} no longer exists.`)
          loadList({ silent: true })
        } else {
          showToast(`Couldn't update ${ticketId}: ${errorMessage(err, 'request failed')}`)
        }
      } finally {
        setPendingIds((prev) => {
          const next = new Set(prev)
          next.delete(ticketId)
          return next
        })
        loadStats()
      }
    },
    [loadList, loadStats, showToast],
  )

  const statsBlockingError = !stats ? statsError : null
  const showStaleBanner = listStatus === 'ready' && Boolean(listError)

  return (
    <div className="adm-page">
      <div className="adm-page__inner">
        <header className="adm-header">
          <div className="adm-header__titles">
            <p className="adm-header__eyebrow">CityVoice · Officer console</p>
            <h1 className="adm-header__title">Complaints dashboard</h1>
          </div>
          <div className="adm-header__actions">
            <p className="adm-header__updated">
              <span
                className={`adm-live-dot${isUpdating ? ' is-paused' : ''}`}
                aria-hidden="true"
              />
              <span>
                Last updated{' '}
                <time dateTime={lastUpdated ? lastUpdated.toISOString() : undefined}>
                  {formatClock(lastUpdated)}
                </time>
              </span>
              <span className="adm-header__auto">
                {isUpdating ? 'Auto-refresh paused while saving' : 'Auto-refresh every 10 s'}
              </span>
            </p>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              onClick={() => refreshAll({ silent: true })}
              disabled={refreshing || isUpdating}
            >
              <RefreshIcon spinning={refreshing} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </header>

        {showStaleBanner ? (
          <div className="adm-banner" role="status">
            Couldn&apos;t refresh ({listError}). Showing the last loaded data.
          </div>
        ) : null}

        {/* Section boundaries: one crashing widget shows a retry card in its
            place instead of blanking the dashboard. New data resets them. */}
        <ErrorBoundary title="Summary figures" resetKeys={[stats]}>
          <KpiRow stats={stats} loading={statsLoading && !stats} error={statsBlockingError} />
        </ErrorBoundary>

        <div className="adm-charts">
          <ErrorBoundary title="Complaints by category" resetKeys={[stats]}>
            <CategoryChart
              byCategory={stats?.byCategory}
              loading={statsLoading && !stats}
              error={statsBlockingError}
              activeCategory={filters.category}
              onSelectCategory={(name) => handleToggleFilter('category', name)}
            />
          </ErrorBoundary>
          <ErrorBoundary title="Complaints by status" resetKeys={[stats]}>
            <StatusChart
              byStatus={stats?.byStatus}
              loading={statsLoading && !stats}
              error={statsBlockingError}
              activeStatus={filters.status}
              onSelectStatus={(name) => handleToggleFilter('status', name)}
            />
          </ErrorBoundary>
        </div>

        <ErrorBoundary title="All complaints" resetKeys={[list, filters, offset]}>
          <section className="adm-card adm-table-card" aria-labelledby="adm-table-title">
            <div className="adm-table-card__head">
              <div>
                <h2 className="adm-card__title" id="adm-table-title">
                  All complaints
                </h2>
                <p className="adm-card__hint">
                  AI-triaged, newest first. Change a status inline to move it along.
                </p>
              </div>
            </div>
            <Filters filters={filters} onChange={handleFilterChange} onClear={handleClearFilters} />
            <div className="adm-table-card__table">
              <ComplaintTable
                items={list.items}
                status={listStatus}
                error={listError}
                hasFilters={hasFilters}
                pendingIds={pendingIds}
                freshIds={freshIds}
                onRetry={() => loadList()}
                onClearFilters={handleClearFilters}
                onStatusChange={handleStatusChange}
              />
            </div>
            {listStatus === 'ready' ? (
              <Pagination
                offset={offset}
                limit={PAGE_SIZE}
                total={list.total}
                onPageChange={setOffset}
              />
            ) : null}
          </section>
        </ErrorBoundary>
      </div>

      <ErrorBoundary title="Notifications" resetKeys={[toast?.id]}>
        <Toast key={toast?.id} message={toast?.message} onDismiss={() => setToast(null)} />
      </ErrorBoundary>
    </div>
  )
}
