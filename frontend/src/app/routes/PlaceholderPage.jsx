import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Hammer } from 'lucide-react'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { EmptyState, PageHeader } from '@/components/ui/page'

const SignInCard = lazyWithRetry(() =>
  import('@/components/auth/SignInCard.jsx').then((m) => ({ default: m.SignInCard })),
)

/**
 * Stand-in for a page a Wave 2 lane is building. `requiresUser` shows the
 * inline sign-in card when signed out (Mine, Me) instead of redirecting.
 */
export function PlaceholderPage({ titleKey, requiresUser = false }) {
  const { t } = useTranslation('common')
  const { user, status } = useAuth()

  return (
    <div className="grid gap-6">
      <PageHeader title={t(titleKey)} />
      {requiresUser && status === 'ready' && !user ? (
        <Suspense fallback={null}>
          <SignInCard />
        </Suspense>
      ) : (
        <EmptyState icon={Hammer} title={t('placeholder.title')} description={t('placeholder.body')} />
      )}
    </div>
  )
}
