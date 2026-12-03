import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { UserAvatar } from '@/components/auth/Avatar.jsx'
import { useAuth } from '@/components/auth/useAuth.js'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'

// Radix DropdownMenu is its own chunk (citizen first-load budget, spec §3).
const UserMenuDropdown = lazyWithRetry(() => import('./UserMenuDropdown.jsx'))

/**
 * Avatar menu for a signed-in user. `workspace="official"` swaps the links
 * (citizen view instead of the official workspace). Renders nothing when
 * signed out.
 */
export function UserMenu({ workspace = 'citizen' }) {
  const { t } = useTranslation('common')
  const { user } = useAuth()
  if (!user) return null

  const placeholder = (
    <span
      className="grid size-11 place-items-center rounded-full sm:size-9"
      aria-label={`${t('auth.accountMenu')}: ${user.name || user.email}`}
      role="img"
    >
      <UserAvatar user={user} size="md" />
    </span>
  )

  return (
    <ErrorBoundary fallback={placeholder}>
      <Suspense fallback={placeholder}>
        <UserMenuDropdown workspace={workspace} />
      </Suspense>
    </ErrorBoundary>
  )
}
