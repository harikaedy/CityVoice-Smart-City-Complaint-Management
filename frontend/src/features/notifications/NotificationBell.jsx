import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { IconButton } from '@/app/controls/IconButton.jsx'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { BellGlyph } from './BellGlyph.jsx'
import { useNotifications } from './notifications-context.js'

// The popover (Radix Popover + list) is its own chunk to keep the citizen first
// load small; it starts loading as soon as a signed-in shell renders the bell.
const NotificationBellPopover = lazyWithRetry(() => import('./NotificationBellPopover.jsx'))

/**
 * 🔔 with the unread badge (spec §7.5). Render it only for signed-in users.
 * Until the popover chunk arrives, a static bell with the live badge shows.
 */
export function NotificationBell({ className }) {
  const { t } = useTranslation('common')
  const { unreadCount } = useNotifications()
  const label = unreadCount > 0 ? t('notif.openWithCount', { count: unreadCount }) : t('notif.open')

  const placeholder = (
    <IconButton label={label} tooltip={t('notif.title')} className={className} aria-disabled="true">
      <BellGlyph count={unreadCount} />
    </IconButton>
  )

  return (
    <ErrorBoundary fallback={placeholder}>
      <Suspense fallback={placeholder}>
        <NotificationBellPopover className={className} />
      </Suspense>
    </ErrorBoundary>
  )
}
