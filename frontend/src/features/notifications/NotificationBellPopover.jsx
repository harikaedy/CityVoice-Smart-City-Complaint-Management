import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Bell, BellOff, CheckCheck, RefreshCw, Sparkles } from 'lucide-react'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/client.js'
import { IconButton } from '@/app/controls/IconButton.jsx'
import { useAuth } from '@/components/auth/useAuth.js'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime, formatRelative } from '@/lib/format.js'
import { categoryLabel, statusLabel, urgencyLabel } from '@/lib/labels.js'
import { notify } from '@/lib/notify.js'
import { ticketPath } from '@/lib/ticket.js'
import { cn } from '@/lib/utils'
import { BellGlyph } from './BellGlyph.jsx'
import { useNotifications } from './notifications-context.js'

const LIST_LIMIT = 20

/** Backend sends English enum values in params; show them translated. */
function translatedParams(t, params = {}) {
  const out = { ...params }
  if (params.status) out.status = statusLabel(t, params.status)
  if (params.category) out.category = categoryLabel(t, params.category)
  if (params.urgency) out.urgency = urgencyLabel(t, params.urgency)
  return out
}

function titleFor(t, i18n, item) {
  const params = translatedParams(t, item.params)
  const key = item.titleKey && i18n.exists(item.titleKey, { ns: 'common' }) ? item.titleKey : 'notif.fallback'
  return t(key, { ...params, ticketId: params.ticketId ?? item.ticketId ?? '' })
}

const TYPE_ICON = {
  new_critical: AlertTriangle,
  retriaged: Sparkles,
}

/**
 * 🔔 with an unread badge and the notifications popover (spec §7.5). Loaded
 * lazily through <NotificationBell/>; render only for signed-in users.
 * The list loads when the popover opens; clicking an item marks it read and
 * opens the complaint (/mine/:id for citizens, the admin drawer for admins).
 */
export default function NotificationBellPopover({ className }) {
  const { t, i18n } = useTranslation('common')
  const navigate = useNavigate()
  const { user } = useAuth()
  const { unreadCount, setUnreadCount, refreshUnread } = useNotifications()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ status: 'idle', items: [] }) // idle | loading | ready | error
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setState((prev) => ({ status: prev.items.length ? 'ready' : 'loading', items: prev.items }))
    try {
      const { items } = await listNotifications({ limit: LIST_LIMIT })
      if (seq !== loadSeq.current) return
      setState({ status: 'ready', items: Array.isArray(items) ? items : [] })
    } catch {
      if (seq === loadSeq.current) setState((prev) => ({ status: prev.items.length ? 'ready' : 'error', items: prev.items }))
    }
  }, [])

  const handleOpenChange = (next) => {
    setOpen(next)
    if (next) {
      load()
      refreshUnread()
    }
  }

  const openItem = async (item) => {
    setOpen(false)
    if (item.ticketId) navigate(ticketPath(item.ticketId, user))
    if (item.readAt) return

    // Optimistic: mark read locally, roll back on failure.
    const readAt = new Date().toISOString()
    setState((prev) => ({ ...prev, items: prev.items.map((n) => (n.id === item.id ? { ...n, readAt } : n)) }))
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await markNotificationRead(item.id)
    } catch (err) {
      setState((prev) => ({ ...prev, items: prev.items.map((n) => (n.id === item.id ? { ...n, readAt: null } : n)) }))
      setUnreadCount((c) => c + 1)
      notify.error(err?.status ? err : t('toast.markReadFailed'))
    }
  }

  const markAll = async () => {
    const before = state.items
    const beforeCount = unreadCount
    const readAt = new Date().toISOString()
    setState((prev) => ({ ...prev, items: prev.items.map((n) => (n.readAt ? n : { ...n, readAt })) }))
    setUnreadCount(0)
    try {
      await markAllNotificationsRead()
      notify.success(t('toast.allRead'))
    } catch (err) {
      setState((prev) => ({ ...prev, items: before }))
      setUnreadCount(beforeCount)
      notify.error(err)
    }
  }

  const label = unreadCount > 0 ? t('notif.openWithCount', { count: unreadCount }) : t('notif.open')
  const hasUnread = state.items.some((n) => !n.readAt) || unreadCount > 0

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <IconButton label={label} tooltip={t('notif.title')} className={className}>
          <BellGlyph count={unreadCount} />
        </IconButton>
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} className="w-[min(92vw,380px)] rounded-xl p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">{t('notif.title')}</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-primary-text"
            onClick={markAll}
            disabled={!hasUnread}
          >
            <CheckCheck aria-hidden="true" />
            {t('notif.markAllRead')}
          </Button>
        </div>

        {state.status === 'loading' && (
          <ul className="grid gap-1 p-2" aria-busy="true" aria-label={t('actions.loading')}>
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex gap-3 rounded-lg p-2">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <div className="grid flex-1 gap-2">
                  <Skeleton className="h-3.5 w-4/5" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </li>
            ))}
          </ul>
        )}

        {state.status === 'error' && (
          <div className="grid justify-items-center gap-3 px-4 py-8 text-center" role="alert">
            <p className="text-sm text-muted-foreground">{t('notif.loadFailed')}</p>
            <Button type="button" variant="outline" size="sm" onClick={load}>
              <RefreshCw aria-hidden="true" />
              {t('actions.retry')}
            </Button>
          </div>
        )}

        {state.status === 'ready' && state.items.length === 0 && (
          <div className="grid justify-items-center gap-2 px-4 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">
              <BellOff className="size-5" strokeWidth={1.75} />
            </span>
            <p className="text-sm font-medium">{t('notif.empty')}</p>
            <p className="text-xs text-muted-foreground">{t('notif.emptyHint')}</p>
          </div>
        )}

        {state.status === 'ready' && state.items.length > 0 && (
          <div className="max-h-[min(420px,60vh)] overflow-y-auto overscroll-contain">
            <ul className="grid gap-0.5 p-1.5">
              {state.items.map((item) => {
                const Icon = TYPE_ICON[item.type] ?? Bell
                const unread = !item.readAt
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-accent',
                        unread && 'bg-primary-soft/60',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 grid size-8 shrink-0 place-items-center rounded-full',
                          item.type === 'new_critical'
                            ? 'bg-critical-bg text-critical-text'
                            : 'bg-primary-soft text-primary-text',
                        )}
                      >
                        <Icon className="size-4" strokeWidth={1.75} />
                      </span>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className={cn('text-sm leading-snug', unread ? 'font-medium' : 'text-muted-foreground')}>
                          {titleFor(t, i18n, item)}
                        </span>
                        <time
                          dateTime={item.createdAt}
                          title={formatDateTime(item.createdAt, i18n.language)}
                          className="text-xs text-muted-foreground"
                        >
                          {formatRelative(item.createdAt, i18n.language)}
                        </time>
                      </span>
                      {unread && (
                        <span className="mt-2 size-2 shrink-0 rounded-full bg-primary">
                          <span className="sr-only">{t('notif.unread')}</span>
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
