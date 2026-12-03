import { useCallback, useEffect, useRef, useState } from 'react'
import { listPublicComplaints } from '@/api/client.js'
import { PAGE_SIZE } from '@/api/constants.js'

const IDLE = { key: null, status: 'idle', items: [], total: 0, error: null, moreError: null, loadingMore: false }

/**
 * Paged public complaints (spec: "Load more", not infinite scroll).
 *
 * `query` is the listPublicComplaints filter object, or null to load nothing. It is
 * compared by value, so a new object with the same filters does not refetch. A
 * changed query resets the list; `loadMore` appends the next page and keeps the
 * current items on screen while it loads. A response that lost the race to a newer
 * request is dropped.
 *
 * @returns {{status: 'idle'|'loading'|'success'|'error', items: Array, total: number,
 *   error: Error | null, moreError: Error | null, loadingMore: boolean, hasMore: boolean,
 *   loadMore: () => void, reload: () => void}}
 */
export function usePublicComplaints(query) {
  const key = query ? JSON.stringify(query) : null
  const [state, setState] = useState(IDLE)
  const seq = useRef(0)

  const fetchPage = useCallback(
    (offset) => {
      const id = ++seq.current // bumped even for a null key, so an old request can't land
      if (key === null) return
      const append = offset > 0
      const filters = JSON.parse(key)
      setState((prev) =>
        append
          ? { ...prev, loadingMore: true, moreError: null }
          : { key, status: 'loading', items: [], total: 0, error: null, moreError: null, loadingMore: false },
      )
      listPublicComplaints({ ...filters, limit: PAGE_SIZE, offset })
        .then((page) => {
          if (id !== seq.current) return
          setState((prev) => ({
            key,
            status: 'success',
            items: append ? [...prev.items, ...page.items] : page.items,
            total: page.total,
            error: null,
            moreError: null,
            loadingMore: false,
          }))
        })
        .catch((error) => {
          if (id !== seq.current) return
          setState((prev) =>
            append
              ? { ...prev, loadingMore: false, moreError: error }
              : { key, status: 'error', items: [], total: 0, error, moreError: null, loadingMore: false },
          )
        })
    },
    [key],
  )

  useEffect(() => {
    fetchPage(0)
  }, [fetchPage])

  // State from an older query is never shown for the current one.
  const current = state.key === key ? state : { ...IDLE, key, status: key === null ? 'idle' : 'loading' }
  const hasMore = current.status === 'success' && current.items.length < current.total

  const loadMore = () => {
    if (!hasMore || current.loadingMore) return
    fetchPage(current.items.length)
  }

  return {
    ...current,
    hasMore,
    loadMore,
    reload: () => fetchPage(0),
  }
}
