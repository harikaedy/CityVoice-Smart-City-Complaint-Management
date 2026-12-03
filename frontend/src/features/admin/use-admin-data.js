import { useCallback, useEffect, useRef, useState } from 'react'
import { getComplaint, getStats, listComplaints } from '@/api/client.js'
import { PAGE_SIZE } from '@/api/constants.js'

/**
 * Small data hooks for the official workspace (spec §12: no data library).
 * Every loader uses a sequence number, so a slow or stale response never
 * overwrites newer state.
 */

export const REFRESH_MS = 10_000
const FRESH_MS = 3_000
const FADE_MS = 1_200
const EMPTY = new Set()

const timeOf = (value) => {
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

/** Run `callback` every `ms` while `enabled` and the tab is visible; once more when it becomes visible. */
export function usePolling(callback, ms, enabled = true) {
  const ref = useRef(callback)
  useEffect(() => {
    ref.current = callback
  })
  useEffect(() => {
    if (!enabled) return undefined
    const timer = setInterval(() => {
      if (!document.hidden) ref.current()
    }, ms)
    const onVisible = () => {
      if (!document.hidden) ref.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ms, enabled])
}

/** GET /stats. `data` survives a failed refresh. */
export function useStats() {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const seq = useRef(0)

  const reload = useCallback(async () => {
    const id = ++seq.current
    try {
      const data = await getStats()
      if (id !== seq.current) return
      setState({ data: data ?? null, error: null, loading: false })
    } catch (error) {
      if (id !== seq.current) return
      setState((prev) => ({ data: prev.data, error, loading: false }))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  return { ...state, reload }
}

/**
 * One page of GET /complaints for the URL filters.
 * - `status`: 'loading' (nothing to show yet) | 'ready' | 'error'
 * - `busy`: a non-silent reload is running over rows already on screen
 * - `freshIds` / `fadingIds`: rows that arrived during an auto-refresh (flash)
 * - `onStepBack(lastPage)`: the page emptied out (rows moved away); go back
 */
export function useComplaintList(filters, page, { onStepBack } = {}) {
  const queryKey = JSON.stringify([filters, page])
  const [state, setState] = useState({
    key: null,
    items: [],
    total: 0,
    status: 'loading',
    error: null,
    busy: false,
    updatedAt: null,
  })
  const [freshIds, setFreshIds] = useState(EMPTY)
  const [fadingIds, setFadingIds] = useState(EMPTY)
  const seq = useRef(0)
  const seen = useRef({ key: null, ids: new Set(), newest: 0 })
  const stepBackRef = useRef(onStepBack)
  useEffect(() => {
    stepBackRef.current = onStepBack
  })

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++seq.current
      const [query, pageNo] = JSON.parse(queryKey)
      if (!silent) {
        setState((prev) => ({
          ...prev,
          status: prev.status === 'ready' ? 'ready' : 'loading',
          busy: prev.status === 'ready',
        }))
      }
      try {
        const data = await listComplaints({ ...query, limit: PAGE_SIZE, offset: (pageNo - 1) * PAGE_SIZE })
        if (id !== seq.current) return
        const items = Array.isArray(data?.items) ? data.items : []
        const total = Number(data?.total) || 0
        const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
        if (items.length === 0 && pageNo > lastPage) {
          stepBackRef.current?.(lastPage)
          return
        }

        // Flag rows that are genuinely new (created after anything seen for this
        // query), not rows that merely shifted in from another page.
        const prevSeen = seen.current
        if (silent && prevSeen.key === queryKey && prevSeen.newest > 0) {
          const arrived = items
            .filter((c) => !prevSeen.ids.has(c.ticketId) && timeOf(c.createdAt) > prevSeen.newest)
            .map((c) => c.ticketId)
          if (arrived.length > 0) setFreshIds(new Set(arrived))
        }
        const newest = items.reduce((max, c) => Math.max(max, timeOf(c.createdAt)), 0)
        seen.current = {
          key: queryKey,
          ids: new Set(items.map((c) => c.ticketId)),
          newest: Math.max(prevSeen.key === queryKey ? prevSeen.newest : 0, newest),
        }

        setState({ key: queryKey, items, total, status: 'ready', error: null, busy: false, updatedAt: Date.now() })
      } catch (error) {
        if (id !== seq.current) return
        // A failed background refresh keeps the rows on screen (with a banner);
        // a failed load of a different query is an error state.
        setState((prev) => ({
          ...prev,
          status: prev.status === 'ready' && prev.key === queryKey ? 'ready' : 'error',
          error,
          busy: false,
        }))
      }
    },
    [queryKey],
  )

  useEffect(() => {
    load()
  }, [load])

  // Flash: highlighted for FRESH_MS, then a slow fade, then cleared.
  useEffect(() => {
    if (freshIds.size === 0) return undefined
    const timer = setTimeout(() => {
      setFadingIds(freshIds)
      setFreshIds(EMPTY)
    }, FRESH_MS)
    return () => clearTimeout(timer)
  }, [freshIds])

  useEffect(() => {
    if (fadingIds.size === 0) return undefined
    const timer = setTimeout(() => setFadingIds(EMPTY), FADE_MS)
    return () => clearTimeout(timer)
  }, [fadingIds])

  /** Merge a server copy into the row; drops any older in-flight list response. */
  const patchItem = useCallback((ticketId, updated) => {
    if (!updated) return
    seq.current += 1
    setState((prev) => ({
      ...prev,
      busy: false,
      items: prev.items.map((c) => (c.ticketId === ticketId ? { ...c, ...updated } : c)),
    }))
  }, [])

  const current = state.key === queryKey || state.status !== 'ready'
  return { ...state, stale: !current, freshIds, fadingIds, reload: load, patchItem }
}

/** GET /complaints/:id for the drawer. Keeps the last complaint while the drawer animates closed. */
export function useComplaintDetail(ticketId) {
  const [state, setState] = useState({ id: null, data: null, error: null, loading: false })
  const seq = useRef(0)

  const reload = useCallback(async () => {
    if (!ticketId) return
    const id = ++seq.current
    setState((prev) =>
      prev.id === ticketId
        ? { ...prev, loading: true }
        : { id: ticketId, data: null, error: null, loading: true },
    )
    try {
      const data = await getComplaint(ticketId)
      if (id !== seq.current) return
      setState({ id: ticketId, data, error: null, loading: false })
    } catch (error) {
      if (id !== seq.current) return
      setState((prev) => ({
        id: ticketId,
        data: prev.id === ticketId ? prev.data : null,
        error,
        loading: false,
      }))
    }
  }, [ticketId])

  useEffect(() => {
    reload()
  }, [reload])

  const patch = useCallback((updated) => {
    if (!updated?.ticketId) return
    seq.current += 1
    setState((prev) =>
      prev.id === updated.ticketId ? { ...prev, data: { ...prev.data, ...updated }, error: null, loading: false } : prev,
    )
  }, [])

  const matches = !ticketId || state.id === ticketId
  return {
    id: matches ? state.id : ticketId,
    data: matches ? state.data : null,
    error: matches ? state.error : null,
    loading: matches ? state.loading : true,
    reload,
    patch,
  }
}
