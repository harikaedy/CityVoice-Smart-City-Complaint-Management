import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  BarChart3,
  CircleDot,
  FilePlus2,
  Home,
  Inbox,
  Languages,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  Monitor,
  SunMoon,
  Ticket,
  User,
} from 'lucide-react'
import { STATUSES, URGENCIES } from '@/api/constants.js'
import { useTheme } from '@/app/theme/theme-context.js'
import { useAuth } from '@/components/auth/useAuth.js'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import i18n, { setLanguage } from '@/i18n/index.js'
import { statusLabel, urgencyLabel } from '@/lib/labels.js'
import { notify } from '@/lib/notify.js'
import { normalizeTicketId, ticketPath } from '@/lib/ticket.js'

/** English label too, so typing English finds items in the Tamil UI (and vice versa). */
const bothLanguages = (key, options) => [
  i18n.t(key, { ns: 'common', lng: 'en', ...options }),
  i18n.t(key, { ns: 'common', lng: 'ta', ...options }),
]

const ICON = 'size-4'

/**
 * ⌘K palette (spec §6.4). Everyone: jump to a ticket, go to Home / Report /
 * Mine / Me, theme, language, sign in/out. Admins also get the workspace pages
 * and quick filters, which land on /admin/complaints?status=…|urgency=….
 */
export default function CommandPalette({ open, onOpenChange }) {
  const { t, i18n: i18nInstance } = useTranslation('common')
  const navigate = useNavigate()
  const { user, isAdmin, requestSignOut } = useAuth()
  const theme = useTheme()
  const [search, setSearch] = useState('')
  const ticketId = normalizeTicketId(search)
  const isTamil = i18nInstance.language === 'ta'

  const run = (action) => {
    onOpenChange(false)
    setSearch('')
    action()
  }

  const go = (path) => run(() => navigate(path))

  const citizenNav = [
    { path: '/', label: 'nav.home', icon: Home },
    { path: '/report', label: 'nav.report', icon: FilePlus2 },
    { path: '/mine', label: 'nav.mine', icon: Inbox },
    { path: '/me', label: 'nav.me', icon: User },
  ]
  const adminNav = [
    { path: '/admin', label: 'nav.overview', icon: LayoutDashboard },
    { path: '/admin/complaints', label: 'nav.complaints', icon: ListChecks },
    { path: '/admin/analytics', label: 'nav.analytics', icon: BarChart3 },
  ]

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setSearch('')
      }}
      title={t('command.title')}
      description={t('command.description')}
      showCloseButton={false}
    >
      <CommandInput value={search} onValueChange={setSearch} placeholder={t('command.placeholder')} />
      <CommandList>
        <CommandEmpty>{t('command.empty')}</CommandEmpty>

        {ticketId && (
          <CommandGroup heading={t('command.groupTicket')} forceMount>
            <CommandItem value={`ticket ${ticketId}`} forceMount onSelect={() => go(ticketPath(ticketId, user))}>
              <Ticket className={ICON} aria-hidden="true" />
              <span>{t('command.openTicket', { ticketId })}</span>
            </CommandItem>
          </CommandGroup>
        )}

        <CommandGroup heading={t('command.groupNavigate')}>
          {(isAdmin ? [...adminNav, ...citizenNav] : citizenNav).map(({ path, label, icon: Icon }) => (
            <CommandItem key={path} value={`nav ${path}`} keywords={bothLanguages(label)} onSelect={() => go(path)}>
              <Icon className={ICON} aria-hidden="true" />
              <span>{t(label)}</span>
            </CommandItem>
          ))}
        </CommandGroup>

        {isAdmin && (
          <CommandGroup heading={t('command.groupFilters')}>
            {URGENCIES.filter((u) => u !== 'Low').map((urgency) => (
              <CommandItem
                key={urgency}
                value={`urgency ${urgency}`}
                keywords={[urgency, ...bothLanguages('command.filterUrgency', { urgency })]}
                onSelect={() => go(`/admin/complaints?urgency=${encodeURIComponent(urgency)}`)}
              >
                <AlertTriangle className={ICON} aria-hidden="true" />
                <span>{t('command.filterUrgency', { urgency: urgencyLabel(t, urgency) })}</span>
              </CommandItem>
            ))}
            {STATUSES.map((status) => (
              <CommandItem
                key={status}
                value={`status ${status}`}
                keywords={[status, ...bothLanguages('command.filterStatus', { status })]}
                onSelect={() => go(`/admin/complaints?status=${encodeURIComponent(status)}`)}
              >
                <CircleDot className={ICON} aria-hidden="true" />
                <span>{t('command.filterStatus', { status: statusLabel(t, status) })}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        <CommandSeparator />

        <CommandGroup heading={t('command.groupPreferences')}>
          <CommandItem value="theme toggle" keywords={[...bothLanguages('command.toggleTheme'), 'dark', 'light']} onSelect={() => run(theme.toggle)}>
            <SunMoon className={ICON} aria-hidden="true" />
            <span>{t('command.toggleTheme')}</span>
          </CommandItem>
          {theme.mode !== 'system' && (
            <CommandItem
              value="theme device"
              keywords={[...bothLanguages('theme.useDevice'), 'system', 'auto']}
              onSelect={() =>
                run(() => {
                  theme.followSystem()
                  notify.info(t('toast.themeDevice'))
                })
              }
            >
              <Monitor className={ICON} aria-hidden="true" />
              <span>{t('theme.useDevice')}</span>
            </CommandItem>
          )}
          <CommandItem
            value="language switch"
            keywords={[...bothLanguages('language.label'), 'english', 'tamil', 'தமிழ்', 'language']}
            onSelect={() => run(() => setLanguage(isTamil ? 'en' : 'ta'))}
          >
            <Languages className={ICON} aria-hidden="true" />
            <span>{isTamil ? t('language.switchToEnglish') : t('language.switchToTamil')}</span>
          </CommandItem>
        </CommandGroup>

        <CommandGroup heading={t('command.groupAccount')}>
          {user ? (
            <CommandItem value="sign out" keywords={bothLanguages('auth.signOut')} onSelect={() => run(requestSignOut)}>
              <LogOut className={ICON} aria-hidden="true" />
              <span>{t('auth.signOut')}</span>
            </CommandItem>
          ) : (
            <CommandItem value="sign in" keywords={bothLanguages('auth.signIn')} onSelect={() => go('/login')}>
              <LogIn className={ICON} aria-hidden="true" />
              <span>{t('auth.signIn')}</span>
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
