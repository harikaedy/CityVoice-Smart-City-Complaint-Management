import { useCallback, useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatRelative } from '@/lib/format.js'
import { cn } from '@/lib/utils'
import { ComplaintDrawer } from './ComplaintDrawer.jsx'
import { ComplaintTable, Pagination } from './ComplaintTable.jsx'
import { FilterBar } from './FilterBar.jsx'
import { REFRESH_MS, useComplaintDetail, useComplaintList, usePolling } from './use-admin-data.js'
import { useStatusCommit } from './use-status-commit.js'

/**
 * Filters + table + pagination + drawer, shared by Overview and Complaints.
 * View state comes from `params` (useWorkspaceParams, i.e. the URL).
 *
 * - Auto-refresh every 10 s (list, plus `onRefresh` for the page's own data),
 *   paused while a status change is pending or saving.
 * - Status changes use delayed commit (useStatusCommit); the drawer closing
 *   or switching ticket flushes a pending change.
 */
export function ComplaintWorkspace({ params, onRefresh, title, fullHeight = false, className }) {
  const { t, i18n } = useTranslation('official')
  const headingId = useId()
  const { filters, page, openId, hasFilters, setFilter, update, clearFilters, setPage, openTicket, closeTicket } = params

  const list = useComplaintList(filters, page, {
    onStepBack: (lastPage) => setPage(lastPage, { replace: true }),
  })
  const detail = useComplaintDetail(openId)

  const refreshRef = useRef(onRefresh)
  useEffect(() => {
    refreshRef.current = onRefresh
  })

  const resync = useCallback(
    (ticketId) => {
      list.reload({ silent: true })
      if (ticketId && ticketId === detail.id) detail.reload()
      refreshRef.current?.()
    },
    [list, detail],
  )

  const commit = useStatusCommit({
    // After the PATCH: show the server copy at once, then refetch row + stats.
    onCommitted: (ticketId, updated) => {
      if (updated?.ticketId === ticketId) {
        list.patchItem(ticketId, updated)
        detail.patch(updated)
      }
      resync(ticketId)
    },
    // Rolled back (error toast already shown): resync with the server.
    onFailed: (ticketId) => resync(ticketId),
  })

  // The drawer closed or switched to another ticket: send any pending change now.
  const { flush } = commit
  useEffect(() => flush, [openId, flush])

  usePolling(
    () => {
      list.reload({ silent: true })
      refreshRef.current?.()
    },
    REFRESH_MS,
    !commit.isBusy,
  )

  const refreshNow = () => {
    list.reload({ silent: true })
    if (openId) detail.reload()
    refreshRef.current?.()
  }

  const fallback = openId ? list.items.find((c) => c.ticketId === openId) : undefined
  const showStale = list.status === 'ready' && Boolean(list.error)

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground shadow-card',
        fullHeight && 'lg:min-h-0 lg:flex-1',
        className,
      )}
    >
      <div className="grid gap-4 border-b p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid gap-0.5">
            <h2 id={headingId} className="text-base font-semibold">
              {title ?? t('table.title')}
            </h2>
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span
                className={cn(
                  'inline-block size-2 rounded-full',
                  commit.isBusy ? 'bg-warning' : 'bg-success motion-safe:animate-pulse',
                )}
                aria-hidden="true"
              />
              <span>{commit.isBusy ? t('table.autoPaused') : t('table.autoRefresh')}</span>
              {list.updatedAt ? (
                <span>· {t('table.updated', { time: formatRelative(list.updatedAt, i18n.language) })}</span>
              ) : null}
              <span className="hidden lg:inline">· {t('table.keyboardHint')}</span>
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={refreshNow} disabled={list.busy}>
            <RefreshCw className={cn(list.busy && 'animate-spin')} aria-hidden="true" />
            {t('table.refresh')}
          </Button>
        </div>

        <FilterBar
          filters={filters}
          hasFilters={hasFilters}
          onFilter={setFilter}
          onSearch={(q) => update({ q: q || null }, { replace: true })}
          onClear={clearFilters}
        />

        {showStale ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-text">
            <span>{t('table.staleBanner')}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => list.reload()}>
              {t('actions.retry', { ns: 'common' })}
            </Button>
          </div>
        ) : null}
      </div>

      <div className={cn('overflow-x-auto', fullHeight && 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto')}>
        <ComplaintTable
          list={list}
          statusOf={commit.statusOf}
          pendingId={commit.pendingId}
          savingIds={commit.savingIds}
          hasFilters={hasFilters}
          onOpen={openTicket}
          onClearFilters={clearFilters}
          stickyHeader={fullHeight}
        />
      </div>

      {list.status === 'ready' ? <Pagination page={page} total={list.total} onPage={(next) => setPage(next)} /> : null}

      <ComplaintDrawer
        openId={openId}
        detail={detail}
        fallback={fallback}
        statusOf={commit.statusOf}
        pendingId={commit.pendingId}
        savingIds={commit.savingIds}
        onChange={commit.change}
        onUndo={commit.undo}
        onClose={() => {
          commit.flush()
          closeTicket()
        }}
      />
    </section>
  )
}
