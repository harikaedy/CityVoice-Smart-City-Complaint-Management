import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Inbox, LoaderCircle, SearchX } from 'lucide-react'
import { PAGE_SIZE } from '@/api/constants.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format.js'
import { categoryLabel, statusLabel, statusTone, urgencyLabel, urgencyTone } from '@/lib/labels.js'
import { cn } from '@/lib/utils'

const isEditable = (el) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.closest('[role="dialog"]'))

function SkeletonRows({ count = 8 }) {
  return Array.from({ length: count }, (_, i) => (
    <tr key={i} className="border-t" aria-hidden="true">
      <td className="px-4 py-3">
        <Skeleton className="h-4 w-16" />
      </td>
      <td className="px-4 py-3">
        <Skeleton className="mb-1.5 h-4 w-56 max-w-full" />
        <Skeleton className="h-3 w-32" />
      </td>
      <td className="hidden px-4 py-3 md:table-cell">
        <Skeleton className="h-4 w-24" />
      </td>
      <td className="px-4 py-3">
        <Skeleton className="h-5 w-16 rounded-full" />
      </td>
      <td className="px-4 py-3">
        <Skeleton className="h-5 w-20 rounded-full" />
      </td>
      <td className="hidden px-4 py-3 sm:table-cell">
        <Skeleton className="h-4 w-16" />
      </td>
    </tr>
  ))
}

/**
 * Complaints table. Click a row (or focus it and press Enter) to open the
 * drawer; J / K (and ↓ / ↑ on a row) move the row focus.
 * Critical rows carry a red edge; rows that arrive on auto-refresh flash.
 */
export function ComplaintTable({
  list,
  statusOf,
  pendingId,
  savingIds,
  hasFilters,
  onOpen,
  onClearFilters,
  stickyHeader = false,
}) {
  const { t, i18n } = useTranslation('official')
  const lng = i18n.language
  const { items, status, error, busy, freshIds, fadingIds } = list
  const buttons = useRef([])
  const [active, setActive] = useState(-1)
  const activeIndex = items.length === 0 ? -1 : Math.min(Math.max(active, 0), items.length - 1)

  const focusRow = useCallback(
    (index) => {
      const clamped = Math.min(Math.max(index, 0), items.length - 1)
      const button = buttons.current[clamped]
      if (!button) return
      setActive(clamped)
      button.focus()
      button.closest('tr')?.scrollIntoView({ block: 'nearest' })
    },
    [items.length],
  )

  // J / K anywhere on the page (not while typing or inside a dialog).
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'j' && key !== 'k') return
      if (isEditable(event.target) || document.querySelector('[role="dialog"][data-state="open"]')) return
      if (items.length === 0) return
      event.preventDefault()
      const inTable = buttons.current.includes(document.activeElement)
      if (!inTable) focusRow(activeIndex < 0 ? 0 : activeIndex)
      else focusRow(activeIndex + (key === 'j' ? 1 : -1))
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [activeIndex, focusRow, items.length])

  if (status === 'error') {
    return (
      <EmptyState
        icon={AlertTriangle}
        title={t('table.loadFailed')}
        description={errorMessage(error)}
        action={
          <Button type="button" variant="outline" onClick={() => list.reload()}>
            {t('actions.retry', { ns: 'common' })}
          </Button>
        }
        className="m-4"
      />
    )
  }

  if (status === 'ready' && items.length === 0) {
    return hasFilters ? (
      <EmptyState
        icon={SearchX}
        title={t('table.noMatchTitle')}
        description={t('table.noMatchBody')}
        action={
          <Button type="button" variant="outline" onClick={onClearFilters}>
            {t('filters.clear')}
          </Button>
        }
        className="m-4"
      />
    ) : (
      <EmptyState
        icon={Inbox}
        title={t('table.emptyTitle')}
        description={t('table.emptyBody')}
        action={
          <Button asChild variant="soft">
            <Link to="/report">{t('table.emptyAction')}</Link>
          </Button>
        }
        className="m-4"
      />
    )
  }

  return (
    <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm" aria-busy={status === 'loading' || busy}>
      <caption className="sr-only">{t('table.caption')}</caption>
      <thead className={cn('text-left text-xs text-muted-foreground', stickyHeader && 'sticky top-0 z-10')}>
        <tr className="bg-card">
          <th scope="col" className="border-b px-4 py-2.5 font-medium">
            {t('table.ticket')}
          </th>
          <th scope="col" className="border-b px-4 py-2.5 font-medium">
            {t('table.complaint')}
          </th>
          <th scope="col" className="hidden border-b px-4 py-2.5 font-medium md:table-cell">
            {t('table.category')}
          </th>
          <th scope="col" className="border-b px-4 py-2.5 font-medium">
            {t('table.urgency')}
          </th>
          <th scope="col" className="border-b px-4 py-2.5 font-medium">
            {t('table.status')}
          </th>
          <th scope="col" className="hidden border-b px-4 py-2.5 font-medium sm:table-cell">
            {t('table.filed')}
          </th>
        </tr>
      </thead>
      <tbody className={cn('transition-opacity duration-150', busy && 'opacity-60')}>
        {status === 'loading' ? (
          <SkeletonRows />
        ) : (
          items.map((complaint, index) => {
            const { ticketId } = complaint
            const shownStatus = statusOf(complaint)
            const critical = complaint.urgency === 'Critical'
            const fresh = freshIds.has(ticketId)
            const fading = fadingIds.has(ticketId)
            const pending = pendingId === ticketId
            const saving = savingIds.has(ticketId)
            const summary = complaint.aiSummary || complaint.description || t('table.noSummary')
            return (
              <tr
                key={ticketId}
                onClick={(event) => {
                  if (event.target.closest('a,button')) return
                  onOpen(ticketId)
                }}
                className={cn(
                  'cursor-pointer transition-colors duration-150 hover:bg-accent/60 focus-within:bg-accent/60',
                  '[&>td]:border-b [&:last-child>td]:border-b-0',
                  critical && 'bg-critical-bg/40 [&>td:first-child]:shadow-[inset_3px_0_0_var(--critical)]',
                  fresh && 'bg-primary-soft hover:bg-primary-soft',
                  fading && 'duration-1000',
                )}
              >
                <td className="px-4 py-3 align-top whitespace-nowrap">
                  <button
                    type="button"
                    ref={(el) => {
                      buttons.current[index] = el
                    }}
                    tabIndex={index === activeIndex ? 0 : -1}
                    onFocus={() => setActive(index)}
                    onClick={() => onOpen(ticketId)}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown') {
                        event.preventDefault()
                        focusRow(index + 1)
                      } else if (event.key === 'ArrowUp') {
                        event.preventDefault()
                        focusRow(index - 1)
                      }
                    }}
                    aria-label={t('table.openTicket', { ticketId })}
                    className="rounded-sm font-mono text-[13px] font-medium text-primary-text underline-offset-4 hover:underline"
                  >
                    {ticketId}
                  </button>
                  {fresh ? (
                    <Badge variant="primary" className="ml-2 animate-in fade-in zoom-in-95">
                      {t('table.newRow')}
                    </Badge>
                  ) : null}
                </td>
                <td className="max-w-0 px-4 py-3 align-top">
                  <p className="truncate font-medium">{summary}</p>
                  <p className="truncate text-xs text-muted-foreground">{complaint.location}</p>
                </td>
                <td className="hidden px-4 py-3 align-top whitespace-nowrap text-muted-foreground md:table-cell">
                  {categoryLabel(t, complaint.category)}
                </td>
                <td className="px-4 py-3 align-top">
                  <Badge variant={urgencyTone(complaint.urgency)}>
                    {critical ? <AlertTriangle aria-hidden="true" /> : null}
                    {urgencyLabel(t, complaint.urgency)}
                  </Badge>
                </td>
                <td className="px-4 py-3 align-top">
                  <Badge variant={statusTone(shownStatus)}>
                    {saving ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
                    {!saving && pending ? <Clock aria-hidden="true" /> : null}
                    {statusLabel(t, shownStatus)}
                  </Badge>
                  {pending || saving ? (
                    <span className="sr-only">{pending ? t('table.pending') : t('table.saving')}</span>
                  ) : null}
                </td>
                <td className="hidden px-4 py-3 align-top whitespace-nowrap text-muted-foreground sm:table-cell">
                  <time dateTime={complaint.createdAt} title={formatDateTime(complaint.createdAt, lng)}>
                    {formatRelative(complaint.createdAt, lng)}
                  </time>
                </td>
              </tr>
            )
          })
        )}
      </tbody>
    </table>
  )
}

/** "1–20 of 134" + previous / next. */
export function Pagination({ page, total, onPage }) {
  const { t, i18n } = useTranslation('official')
  const lng = i18n.language
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (total === 0) return null
  const from = (page - 1) * PAGE_SIZE + 1
  const to = Math.min(total, page * PAGE_SIZE)

  return (
    <nav aria-label={t('pagination.label')} className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
      <p className="text-sm text-muted-foreground" data-numeric>
        {t('pagination.range', { from: formatNumber(from, lng), to: formatNumber(to, lng), total: formatNumber(total, lng) })}
      </p>
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground" data-numeric>
          {t('pagination.page', { page: formatNumber(page, lng), pages: formatNumber(pages, lng) })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label={t('pagination.previous')}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label={t('pagination.next')}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  )
}
