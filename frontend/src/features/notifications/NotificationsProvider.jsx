import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getUnreadCount } from '@/api/client.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { NotificationsContext, UNREAD_POLL_MS } from './notifications-context.js'

/**
 * Keeps the bell's unread count fresh while someone is signed in: every 30 s
 * while the tab is visible, and right away when the window regains focus.
 * Signed out → no requests, count 0.
 */
export function NotificationsProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  // The count belongs to one user; after sign-out/switch it reads as 0 until refreshed.
  const [entry, setEntry] = useState({ userId: null, count: 0 })
  const unreadCount = userId && entry.userId === userId ? entry.count : 0
  const requestSeq = useRef(0)

  /** Accepts a number or an updater `(count) => count`, like setState. */
  const setUnreadCount = useCallback(
    (next) =>
      setEntry((prev) => {
        const base = prev.userId === userId ? prev.count : 0
        const value = typeof next === 'function' ? next(base) : next
        return { userId, count: Math.max(0, Number(value) || 0) }
      }),
    [userId],
  )

  const refreshUnread = useCallback(async () => {
    if (!userId) return
    const seq = ++requestSeq.current
    try {
      const { count } = await getUnreadCount()
      // Ignore stale answers (an older request finishing after a newer one).
      if (seq === requestSeq.current) setUnreadCount(count)
    } catch {
      // Keep the last known count; the next poll tries again.
    }
  }, [userId, setUnreadCount])

  useEffect(() => {
    if (!userId) {
      requestSeq.current += 1 // drop any in-flight answer from the previous user
      return undefined
    }

    refreshUnread()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshUnread()
    }, UNREAD_POLL_MS)
    const onFocus = () => refreshUnread()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshUnread()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, refreshUnread])

  const value = useMemo(
    () => ({ unreadCount, refreshUnread, setUnreadCount }),
    [unreadCount, refreshUnread, setUnreadCount],
  )

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}
