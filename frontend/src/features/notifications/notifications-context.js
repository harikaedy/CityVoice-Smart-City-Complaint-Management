import { createContext, useContext } from 'react'

/** Poll interval for the unread badge (spec §7.5). */
export const UNREAD_POLL_MS = 30_000

/**
 * Notifications context value:
 * {
 *   unreadCount: number,
 *   refreshUnread(): Promise<void>,         // re-fetch the badge now
 *   setUnreadCount(updater): void,          // optimistic badge updates
 * }
 */
export const NotificationsContext = createContext(null)

export function useNotifications() {
  const ctx = useContext(NotificationsContext)
  if (!ctx) throw new Error('useNotifications must be used inside <NotificationsProvider>')
  return ctx
}
