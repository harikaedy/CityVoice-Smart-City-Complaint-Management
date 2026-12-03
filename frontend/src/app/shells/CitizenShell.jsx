import { Suspense, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FilePlus2, Home, Inbox, LayoutList, User } from 'lucide-react'
import { LanguageToggle } from '@/app/controls/LanguageToggle.jsx'
import { ThemeToggle } from '@/app/controls/ThemeToggle.jsx'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { Button } from '@/components/ui/button'
import { PageSkeleton } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { SearchTrigger } from '@/features/command/index.js'
import { NotificationBell } from '@/features/notifications/index.js'
import { notify } from '@/lib/notify.js'
import { useKeyboardOpen } from '@/lib/use-keyboard-open.js'
import { cn } from '@/lib/utils'
import { Brand } from './Brand.jsx'
import { SkipLink } from './SkipLink.jsx'
import { UserMenu } from './UserMenu.jsx'

// The dialog (Radix Dialog + GIS) loads on first use, outside the first-load JS.
const SignInDialog = lazyWithRetry(() =>
  import('@/components/auth/SignInDialog.jsx').then((m) => ({ default: m.SignInDialog })),
)

const TABS = [
  { to: '/', label: 'nav.home', icon: Home, end: true },
  { to: '/report', label: 'nav.report', icon: FilePlus2, primary: true },
  { to: '/complaints', label: 'nav.complaints', icon: LayoutList },
  { to: '/mine', label: 'nav.mine', icon: Inbox },
  { to: '/me', label: 'nav.me', icon: User },
]

const DESKTOP_NAV = [
  { to: '/', label: 'nav.home', end: true },
  { to: '/complaints', label: 'nav.complaints' },
  { to: '/mine', label: 'nav.mine' },
]

function TopBarSignIn() {
  const { t } = useTranslation('common')
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [requested, setRequested] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="h-11 px-4 sm:h-8"
        onPointerEnter={() => setRequested(true)}
        onFocus={() => setRequested(true)}
        onClick={() => {
          setRequested(true)
          setOpen(true)
        }}
      >
        {t('auth.signIn')}
      </Button>
      {requested && (
        <Suspense fallback={null}>
          <SignInDialog
            open={open}
            onOpenChange={setOpen}
            onSignedIn={(user) => {
              notify.success(t('auth.signedInToast', { name: user?.name || user?.email || '' }))
              // Officials go to their workspace; citizens stay where they are (spec §7.4).
              if (user?.role === 'admin') navigate('/admin')
            }}
          />
        </Suspense>
      )}
    </>
  )
}

/**
 * Citizen layout (spec §6.1): slim top bar everywhere, Home/Mine links from
 * 1024 px, bottom tabs below that. Pages render inside a centred column
 * (max 1100 px, 16/24 px gutters); the bottom padding clears the tab bar.
 */
export function CitizenShell() {
  const { t } = useTranslation('common')
  const { pathname } = useLocation()
  const { user, status } = useAuth()
  const keyboardOpen = useKeyboardOpen()

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />

      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-[1100px] items-center gap-1 px-3 sm:gap-2 sm:px-6">
          <Brand />

          <nav aria-label={t('nav.primary')} className="ml-4 hidden lg:block">
            <ul className="flex items-center gap-1">
              {DESKTOP_NAV.map(({ to, label, end }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      cn(
                        'inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-primary-soft text-primary-text'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )
                    }
                  >
                    {t(label)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex-1" />

          <SearchTrigger className="mr-1 hidden lg:inline-flex" />
          <SearchTrigger compact className="hidden sm:inline-flex lg:hidden" />
          <LanguageToggle />
          <ThemeToggle />
          {user && <NotificationBell />}
          {status === 'loading' ? (
            <Skeleton className="size-9 rounded-full" aria-hidden="true" />
          ) : user ? (
            <UserMenu workspace="citizen" />
          ) : (
            <TopBarSignIn />
          )}
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div
          className={cn(
            'mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 sm:py-8',
            'pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12',
          )}
        >
          {/* A crashing page shows a fallback here; the bars stay usable and
              navigating elsewhere clears the error. */}
          <ErrorBoundary variant="page" resetKeys={[pathname]}>
            <Suspense fallback={<PageSkeleton />}>
              <div key={pathname} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      {/* Bottom tabs (phones/tablets). Hidden while the on-screen keyboard is up. */}
      <nav
        aria-label={t('nav.tabs')}
        hidden={keyboardOpen}
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 pb-safe backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {TABS.map(({ to, label, icon: Icon, end, primary }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                    isActive ? 'text-primary-text' : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'grid h-7 w-12 place-items-center rounded-full transition-colors',
                        primary
                          ? 'bg-primary-gradient text-primary-gradient-foreground shadow-glow'
                          : isActive && 'bg-primary-soft',
                      )}
                    >
                      <Icon className="size-[18px]" strokeWidth={isActive ? 2.25 : 1.75} />
                    </span>
                    <span className="max-w-full truncate px-1">{t(label)}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
