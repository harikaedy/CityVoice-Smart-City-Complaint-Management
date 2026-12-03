import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * Shown by the route guards while the session check is in flight: a skeleton
 * of the page, not a full-page spinner (spec §8.2).
 */
export function AuthPending({ label }) {
  const { t } = useTranslation('common')
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 p-4 sm:p-6" role="status" aria-live="polite">
      <span className="sr-only">{label || t('auth.checking')}</span>
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  )
}
