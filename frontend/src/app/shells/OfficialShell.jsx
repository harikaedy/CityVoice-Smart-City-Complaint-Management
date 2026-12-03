import { Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BarChart3,
  Flag,
  LayoutDashboard,
  ListChecks,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Users,
} from 'lucide-react'
import { IconButton } from '@/app/controls/IconButton.jsx'
import { LanguageToggle } from '@/app/controls/LanguageToggle.jsx'
import { ThemeToggle } from '@/app/controls/ThemeToggle.jsx'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { PageSkeleton } from '@/components/ui/page'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SearchTrigger } from '@/features/command/index.js'
import { NotificationBell } from '@/features/notifications/index.js'
import { cn } from '@/lib/utils'
import { Brand } from './Brand.jsx'
import { SkipLink } from './SkipLink.jsx'
import { UserMenu } from './UserMenu.jsx'

const COLLAPSE_KEY = 'cv-sidebar-collapsed'

const NAV = [
  { to: '/admin', label: 'nav.overview', icon: LayoutDashboard, end: true },
  { to: '/admin/complaints', label: 'nav.complaints', icon: ListChecks },
  { to: '/admin/analytics', label: 'nav.analytics', icon: BarChart3 },
]

// Reserved for the parked governance design (spec §6.3). Hidden until it lands;
// flip `enabled` (and add the routes) to show them.
const RESERVED_NAV = [
  { to: '/admin/escalated', label: 'nav.escalated', icon: Flag, enabled: false },
  { to: '/admin/team', label: 'nav.team', icon: Users, enabled: false },
]

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

function NavItem({ item, collapsed, onNavigate }) {
  const { t } = useTranslation('common')
  const { to, label, icon: Icon, end } = item
  const link = (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
          collapsed && 'justify-center px-0',
          isActive
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={cn('size-[18px] shrink-0', isActive && 'text-primary')} strokeWidth={1.75} aria-hidden="true" />
          <span className={cn(collapsed && 'sr-only')}>{t(label)}</span>
        </>
      )}
    </NavLink>
  )

  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {t(label)}
      </TooltipContent>
    </Tooltip>
  )
}

function SidebarNav({ collapsed = false, onNavigate }) {
  const { t } = useTranslation('common')
  const reserved = RESERVED_NAV.filter((item) => item.enabled)
  return (
    <nav aria-label={t('nav.officialNav')} className="grid gap-4 px-2">
      <ul className="grid gap-1">
        {NAV.map((item) => (
          <li key={item.to}>
            <NavItem item={item} collapsed={collapsed} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
      {/* Reserved slots: Escalated, Team (spec §6.3). */}
      <div data-slot="reserved-nav" hidden={reserved.length === 0}>
        {!collapsed && (
          <p className="px-3 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {t('nav.later')}
          </p>
        )}
        <ul className="grid gap-1">
          {reserved.map((item) => (
            <li key={item.to}>
              <NavItem item={item} collapsed={collapsed} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}

/** Top-bar title for the current workspace page. */
function usePageTitle() {
  const { pathname } = useLocation()
  const match = [...NAV].sort((a, b) => b.to.length - a.to.length).find((item) => pathname.startsWith(item.to))
  return match?.label ?? 'nav.overview'
}

/**
 * Official workspace layout (spec §6.2): collapsible sidebar on desktop, a
 * sheet on phones, and a top bar with ⌘K, EN/த, ☾, 🔔 and the avatar.
 * Pages render in a full-width, padded <main> (16 px / 24 px from lg) and own
 * their own layout (KPI grids, tables, the drawer).
 */
export function OfficialShell() {
  const { t } = useTranslation('common')
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  // The mobile menu is open for the page it was opened on; any navigation
  // (sidebar link, logo, palette) closes it without an effect.
  const [sheetPath, setSheetPath] = useState(null)
  const sheetOpen = sheetPath === pathname
  const setSheetOpen = (open) => setSheetPath(open ? pathname : null)
  const titleKey = usePageTitle()

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
    } catch {
      // storage blocked
    }
  }, [collapsed])

  return (
    <div className="flex min-h-dvh bg-background">
      <SkipLink />

      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className={cn('flex h-14 items-center px-3', collapsed && 'justify-center px-0')}>
          <Brand to="/admin" compact={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto py-3">
          <SidebarNav collapsed={collapsed} />
        </div>
        <div className={cn('border-t border-sidebar-border p-2', collapsed && 'flex justify-center')}>
          <IconButton
            label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
            tipAlign="start"
            tipSide={collapsed ? 'right' : 'top'}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
          <div className="flex h-14 items-center gap-1 px-3 sm:gap-2 lg:px-6">
            <IconButton
              label={t('nav.openMenu')}
              onClick={() => setSheetOpen(true)}
              tipAlign="start"
              className="lg:hidden"
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
            >
              <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </IconButton>
            <p className="truncate text-sm font-semibold">{t(titleKey)}</p>

            <div className="flex-1" />

            <SearchTrigger className="mr-1 hidden md:inline-flex" />
            <SearchTrigger compact className="md:hidden" />
            {/* Reserved "Acting as" switcher slot (spec §6.3). */}
            <div data-slot="acting-as" hidden aria-label={t('nav.actingAs')} />
            <LanguageToggle />
            <ThemeToggle />
            <NotificationBell />
            <UserMenu workspace="official" />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none lg:p-6">
          <ErrorBoundary variant="page" resetKeys={[pathname]}>
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="h-14 flex-row items-center px-3 py-0">
            <SheetTitle className="sr-only">{t('nav.officialWorkspace')}</SheetTitle>
            <SheetDescription className="sr-only">{t('nav.officialNav')}</SheetDescription>
            <Brand to="/admin" />
          </SheetHeader>
          <div className="py-3">
            <SidebarNav onNavigate={() => setSheetOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

export default OfficialShell
