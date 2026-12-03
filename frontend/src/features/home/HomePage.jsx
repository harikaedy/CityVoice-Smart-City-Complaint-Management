import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { useAuth } from '@/components/auth/useAuth.js'
import { PageHeader } from '@/components/ui/page'
import { Skeleton } from '@/components/ui/skeleton'
import { ReportBox } from '@/features/report/ReportBox.jsx'

// Signed-in only, so the cards stay out of the signed-out first load.
const RecentComplaints = lazyWithRetry(() => import('./RecentComplaints.jsx'))
// Signed-out only and secondary to the report box: its own small chunk.
const CityStats = lazyWithRetry(() => import('./CityStats.jsx'))

function StatsFallback() {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[74px] rounded-xl" />
      ))}
    </div>
  )
}

function firstNameOf(user) {
  const source = (user?.name || '').trim() || (user?.email || '').split('@')[0] || ''
  return source.split(/\s+/)[0] || ''
}

/**
 * Home "/" — action-first (spec §6.1): greeting (signed in) or tagline + live
 * city stats (signed out), the report box, and the latest complaints.
 * The ReportBox keeps the same place in the tree across auth changes, so
 * signing in from its dialog (and the auto-submit that follows) never
 * remounts it.
 */
export default function HomePage() {
  const { t } = useTranslation('citizen')
  const { user, status } = useAuth()
  const signedIn = Boolean(user)

  let header
  if (status === 'loading') {
    header = (
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
    )
  } else if (signedIn) {
    header = (
      <PageHeader
        eyebrow={t('home.eyebrow')}
        title={t('home.greeting', { name: firstNameOf(user) })}
        description={t('home.signedInLead')}
      />
    )
  } else {
    header = (
      <>
        <PageHeader
          eyebrow={
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              {t('home.eyebrowSignedOut')}
            </span>
          }
          title={t('home.tagline')}
          description={t('home.signedOutLead')}
        />
        <Suspense fallback={<StatsFallback />}>
          <CityStats />
        </Suspense>
      </>
    )
  }

  return (
    <div className="grid gap-6">
      {header}
      <div
        className={
          signedIn ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]' : 'mx-auto grid w-full max-w-3xl gap-6'
        }
      >
        <ReportBox />
        {signedIn && (
          <Suspense fallback={<Skeleton className="h-64 rounded-xl" aria-hidden="true" />}>
            <RecentComplaints userId={user.id} />
          </Suspense>
        )}
      </div>
    </div>
  )
}
