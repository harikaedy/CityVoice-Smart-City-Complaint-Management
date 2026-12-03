import { Suspense } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Inbox, LayoutDashboard, LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '@/app/theme/theme-context.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { UserAvatar } from '@/components/auth/Avatar.jsx'
import { useAuth } from '@/components/auth/useAuth.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { setLanguage } from '@/i18n/index.js'
import { notify } from '@/lib/notify.js'
import { cn } from '@/lib/utils'

const SignInCard = lazyWithRetry(() =>
  import('@/components/auth/SignInCard.jsx').then((m) => ({ default: m.SignInCard })),
)

/**
 * Segmented control built on native radios: arrow keys, focus and
 * screen-reader semantics come for free. 44 px targets on touch.
 */
function Segmented({ name, legend, options, value, onChange }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1">
        {options.map((option) => {
          const Icon = option.icon
          const checked = value === option.value
          return (
            <label
              key={option.value}
              lang={option.lang}
              className={cn(
                'relative inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring sm:min-h-9',
                checked ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {Icon && <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />}
              {option.label}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function Preferences() {
  const { t, i18n } = useTranslation('citizen')
  const { mode, setMode, followSystem, resolved } = useTheme()
  const language = i18n.language === 'ta' ? 'ta' : 'en'

  return (
    <section aria-labelledby="me-prefs-title" className="grid gap-5 rounded-xl border bg-card p-4 shadow-card sm:p-5">
      <h2 id="me-prefs-title" className="text-base font-semibold">
        {t('me.preferences')}
      </h2>

      <Segmented
        name="language"
        legend={t('language.label', { ns: 'common' })}
        value={language}
        onChange={(next) => setLanguage(next)}
        options={[
          { value: 'en', label: t('language.en', { ns: 'common' }), lang: 'en' },
          { value: 'ta', label: t('language.ta', { ns: 'common' }), lang: 'ta' },
        ]}
      />

      <div className="grid gap-2">
        <Segmented
          name="theme"
          legend={t('me.theme')}
          value={mode}
          onChange={(next) => {
            if (next === 'system') {
              followSystem()
              notify.info(t('toast.themeDevice', { ns: 'common' }))
            } else {
              setMode(next)
            }
          }}
          options={[
            { value: 'light', label: t('theme.light', { ns: 'common' }), icon: Sun },
            { value: 'dark', label: t('theme.dark', { ns: 'common' }), icon: Moon },
            { value: 'system', label: t('theme.system', { ns: 'common' }), icon: Monitor },
          ]}
        />
        <p className="text-xs text-muted-foreground">
          {mode === 'system'
            ? t('me.themeFollowing', { theme: t(resolved === 'dark' ? 'theme.dark' : 'theme.light', { ns: 'common' }) })
            : t('me.themeFixed')}
        </p>
        {mode !== 'system' && (
          <Button type="button" variant="ghost" size="sm" className="h-11 w-fit sm:h-8" onClick={() => {
            followSystem()
            notify.info(t('toast.themeDevice', { ns: 'common' }))
          }}>
            <Monitor aria-hidden="true" />
            {t('theme.useDevice', { ns: 'common' })}
          </Button>
        )}
      </div>
    </section>
  )
}

/** /me — profile, language, theme (incl. "Use device theme"), sign out (spec §6.1). */
export default function MePage() {
  const { t } = useTranslation('citizen')
  const { user, status, isAdmin, requestSignOut } = useAuth()

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader title={t('me.title')} description={t('me.lead')} />

      {status === 'loading' ? (
        <div className="grid gap-4" aria-hidden="true">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
      ) : !user ? (
        <>
          <Suspense fallback={<div className="shimmer mx-auto h-56 w-full max-w-md rounded-xl" aria-hidden="true" />}>
            <SignInCard title={t('me.signIn.title')} body={t('me.signIn.body')} />
          </Suspense>
          <Preferences />
        </>
      ) : (
        <>
          <section
            aria-labelledby="me-profile-name"
            className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-card sm:p-5"
          >
            <UserAvatar user={user} size="xl" />
            <div className="grid min-w-0 gap-0.5">
              <h2 id="me-profile-name" className="truncate text-lg font-semibold">
                {user.name || user.email}
              </h2>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <Badge variant={isAdmin ? 'primary' : 'neutral'} className="mt-1">
                {isAdmin ? t('auth.roleAdmin', { ns: 'common' }) : t('auth.roleCitizen', { ns: 'common' })}
              </Badge>
            </div>
          </section>

          <nav aria-label={t('me.shortcuts')} className="grid overflow-hidden rounded-xl border bg-card shadow-card">
            <Link
              to="/mine"
              className="flex min-h-12 items-center gap-3 px-4 text-sm font-medium transition-colors hover:bg-accent"
            >
              <Inbox className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              {t('auth.myComplaints', { ns: 'common' })}
              <ChevronRight className="ml-auto size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className="flex min-h-12 items-center gap-3 border-t px-4 text-sm font-medium transition-colors hover:bg-accent"
              >
                <LayoutDashboard className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                {t('nav.officialWorkspace', { ns: 'common' })}
                <ChevronRight className="ml-auto size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            )}
          </nav>

          <Preferences />

          <Button type="button" variant="outline" className="w-full text-critical-text sm:w-fit" onClick={requestSignOut}>
            <LogOut aria-hidden="true" />
            {t('auth.signOut', { ns: 'common' })}
          </Button>
        </>
      )}
    </div>
  )
}
