import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { updateStatus } from '@/api/client.js'
import { errorMessage } from '@/lib/errors.js'
import { statusLabel } from '@/lib/labels.js'
import { notify } from '@/lib/notify.js'

export const UNDO_MS = 5_000

/**
 * "Delayed commit" status changes (spec §7.5, decision 24).
 *
 * change() shows the new status at once (an override on top of server data)
 * and starts a 5 s undo toast. The PATCH is sent only when the countdown ends.
 * Undo reverts locally and nothing reaches the server.
 *
 * A pending change is flushed (sent now) by flush() — call it when the drawer
 * closes — when another change starts, when the workspace unmounts (route
 * change), and on `pagehide`, where it goes out with fetch keepalive.
 *
 * PATCHes are sent one after another so two quick changes to the same ticket
 * can't arrive out of order.
 */
export function useStatusCommit({ onCommitted, onFailed } = {}) {
  const { t } = useTranslation('official')
  const [overrides, setOverrides] = useState({}) // ticketId -> displayed status
  const [pendingId, setPendingId] = useState(null) // ticket with an unsent change
  const [savingIds, setSavingIds] = useState(() => new Set())

  const pendingRef = useRef(null) // { ticketId, from, to, keepalive, handle }
  const savingRef = useRef(new Map()) // ticketId -> in-flight PATCH count
  const chain = useRef(Promise.resolve())
  const latest = useRef({ onCommitted, onFailed, t })
  useEffect(() => {
    latest.current = { onCommitted, onFailed, t }
  })

  const setOverride = useCallback((ticketId, status) => {
    setOverrides((prev) => {
      if (status === null && !(ticketId in prev)) return prev
      const next = { ...prev }
      if (status === null) delete next[ticketId]
      else next[ticketId] = status
      return next
    })
  }, [])

  const trackSaving = useCallback((ticketId, delta) => {
    const map = savingRef.current
    const count = (map.get(ticketId) ?? 0) + delta
    if (count > 0) map.set(ticketId, count)
    else map.delete(ticketId)
    setSavingIds(new Set(map.keys()))
  }, [])

  // The override can go once the server copy is in, unless a newer change
  // to the same ticket is still waiting.
  const settleOverride = useCallback(
    (ticketId) => {
      if (pendingRef.current?.ticketId === ticketId) return
      if ((savingRef.current.get(ticketId) ?? 0) > 0) return
      setOverride(ticketId, null)
    },
    [setOverride],
  )

  const send = useCallback(
    (entry) => {
      const { ticketId, to } = entry

      if (entry.keepalive) {
        // The page is going away: fire and forget, don't wait for the queue.
        updateStatus(ticketId, to, { keepalive: true }).catch(() => {})
        return
      }

      trackSaving(ticketId, 1)
      const run = async () => {
        try {
          const updated = await updateStatus(ticketId, to)
          trackSaving(ticketId, -1)
          latest.current.onCommitted?.(ticketId, updated)
          settleOverride(ticketId)
        } catch (err) {
          trackSaving(ticketId, -1)
          settleOverride(ticketId) // roll back to the server's status
          const { t: tr, onFailed: failed } = latest.current
          if (err?.status === 409) {
            notify.error(tr('drawer.conflict'))
          } else {
            notify.error(tr('drawer.saveFailed', { ticketId }), { description: errorMessage(err) })
          }
          failed?.(ticketId, err)
        }
      }
      chain.current = chain.current.then(run, run)
    },
    [settleOverride, trackSaving],
  )

  /** Start a change. A different pending change is sent first. */
  const change = useCallback(
    (ticketId, from, to) => {
      if (!ticketId || !to || from === to) return
      pendingRef.current?.handle?.commitNow()

      const entry = { ticketId, from, to, keepalive: false, handle: null }
      pendingRef.current = entry
      setPendingId(ticketId)
      setOverride(ticketId, to)

      const finish = () => {
        if (pendingRef.current === entry) {
          pendingRef.current = null
          setPendingId(null)
        }
      }
      const { t: tr } = latest.current
      entry.handle = notify.undo(tr('toast.marked', { ticketId, status: statusLabel(tr, to) }), {
        duration: UNDO_MS,
        onUndo: () => {
          finish()
          // An earlier change to this ticket may still be saving: show its target.
          if ((savingRef.current.get(ticketId) ?? 0) > 0) setOverride(ticketId, from)
          else setOverride(ticketId, null)
          notify.info(tr('toast.undone', { ns: 'common' }))
        },
        onCommit: () => {
          finish()
          send(entry)
        },
      })
    },
    [send, setOverride],
  )

  /** Send the pending change now (drawer close, navigation). */
  const flush = useCallback(() => {
    pendingRef.current?.handle?.commitNow()
  }, [])

  /** Undo the pending change (inline Undo button; same as the toast's). */
  const undo = useCallback(() => {
    pendingRef.current?.handle?.cancel()
  }, [])

  useEffect(() => {
    const onPageHide = () => {
      const entry = pendingRef.current
      if (!entry) return
      entry.keepalive = true
      entry.handle?.commitNow()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      // Unmount = the route changed: never leave a change unsent.
      pendingRef.current?.handle?.commitNow()
    }
  }, [])

  const statusOf = useCallback(
    (complaint) => (complaint ? (overrides[complaint.ticketId] ?? complaint.status) : undefined),
    [overrides],
  )

  return {
    statusOf,
    pendingId,
    savingIds,
    isBusy: pendingId !== null || savingIds.size > 0,
    change,
    flush,
    undo,
  }
}
