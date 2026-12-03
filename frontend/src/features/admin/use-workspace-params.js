import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { CATEGORIES, STATUSES, URGENCIES } from '@/api/constants.js'
import { normalizeTicketId } from '@/lib/ticket.js'

/**
 * Official workspace view state lives in the URL (spec §6.2, §8.5):
 * ?status=&urgency=&category=&q=&sort=&page=&open=CV-####
 * so a view can be shared, survives a reload and works with back/forward.
 */

export const SORTS = ['newest', 'oldest', 'urgency']
export const DEFAULT_SORT = 'newest'
const MAX_QUERY = 100

const pick = (value, allowed) => (allowed.includes(value) ? value : '')

function isDefault(key, value) {
  if (value === null || value === undefined || value === '') return true
  if (key === 'sort') return value === DEFAULT_SORT
  if (key === 'page') return Number(value) <= 1
  return false
}

export function useWorkspaceParams() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()

  const status = pick(params.get('status'), STATUSES)
  const urgency = pick(params.get('urgency'), URGENCIES)
  const category = pick(params.get('category'), CATEGORIES)
  const q = (params.get('q') ?? '').trim().slice(0, MAX_QUERY)
  const sort = pick(params.get('sort'), SORTS) || DEFAULT_SORT
  const pageRaw = Number.parseInt(params.get('page') ?? '', 10)
  const page = Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw : 1
  const rawOpen = (params.get('open') ?? '').trim()
  const openId = rawOpen ? (normalizeTicketId(rawOpen) ?? rawOpen) : null

  const filters = useMemo(() => ({ status, urgency, category, q, sort }), [status, urgency, category, q, sort])
  const hasFilters = Boolean(status || urgency || category || q)

  /**
   * Patch the query string. Changing anything but `page`/`open` goes back to page 1.
   * `replace` for high-frequency changes (typing); `state` rides along on the entry.
   */
  const update = useCallback(
    (patch, { replace = false, keepPage = false, state } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(patch)) {
            if (isDefault(key, value)) next.delete(key)
            else next.set(key, String(value))
          }
          if (!keepPage && !('page' in patch)) next.delete('page')
          return next
        },
        { replace, state, preventScrollReset: true },
      )
    },
    [setParams],
  )

  const setFilter = useCallback((key, value, options) => update({ [key]: value || null }, options), [update])

  const toggleFilter = useCallback(
    (key, value) => update({ [key]: filters[key] === value ? null : value }),
    [filters, update],
  )

  const clearFilters = useCallback(
    () => update({ status: null, urgency: null, category: null, q: null }),
    [update],
  )

  const setPage = useCallback(
    (nextPage, { replace = false } = {}) => update({ page: nextPage }, { keepPage: true, replace }),
    [update],
  )

  // Opening pushes an entry (Back closes the drawer); closing pops that entry
  // when we pushed it, otherwise (a shared ?open= link) it just drops the param.
  const openTicket = useCallback(
    (ticketId) => update({ open: ticketId }, { keepPage: true, state: { cvDrawer: true } }),
    [update],
  )

  const drawerPushed = Boolean(location.state?.cvDrawer)
  const closeTicket = useCallback(() => {
    if (drawerPushed) navigate(-1)
    else update({ open: null }, { keepPage: true, replace: true })
  }, [drawerPushed, navigate, update])

  return {
    filters,
    page,
    openId,
    hasFilters,
    update,
    setFilter,
    toggleFilter,
    clearFilters,
    setPage,
    openTicket,
    closeTicket,
  }
}
