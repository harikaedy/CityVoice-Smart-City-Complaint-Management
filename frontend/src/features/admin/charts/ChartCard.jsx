import { Suspense, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChartBar } from 'lucide-react'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors.js'
import { cn } from '@/lib/utils'

export function ChartSkeleton({ className }) {
  return (
    <div className={cn('grid h-56 content-end gap-2', className)} aria-hidden="true">
      <Skeleton className="h-6 w-4/5" />
      <Skeleton className="h-6 w-3/5" />
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-6 w-2/5" />
      <Skeleton className="h-6 w-1/4" />
    </div>
  )
}

/**
 * A chart section: heading + loading / error / empty / chart.
 * `state`: 'loading' | 'error' | 'empty' | 'ready'.
 */
export function ChartCard({ title, description, state, error, onRetry, emptyAction, skeletonClassName, className, children }) {
  const { t } = useTranslation('official')
  const headingId = useId()

  let body
  if (state === 'loading') {
    body = <ChartSkeleton className={skeletonClassName} />
  } else if (state === 'error') {
    body = (
      <div className="grid justify-items-center gap-2 py-10 text-center">
        <span className="grid size-10 place-items-center rounded-xl bg-critical-bg text-critical-text" aria-hidden="true">
          <AlertTriangle className="size-5" strokeWidth={1.75} />
        </span>
        <p className="text-sm font-semibold">{t('charts.unavailable')}</p>
        {error ? <p className="max-w-xs text-sm text-muted-foreground">{errorMessage(error)}</p> : null}
        {onRetry ? (
          <Button type="button" variant="outline" size="sm" className="mt-1" onClick={onRetry}>
            {t('actions.retry', { ns: 'common' })}
          </Button>
        ) : null}
      </div>
    )
  } else if (state === 'empty') {
    body = (
      <div className="grid justify-items-center gap-2 py-10 text-center">
        <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary-text" aria-hidden="true">
          <ChartBar className="size-5" strokeWidth={1.75} />
        </span>
        <p className="text-sm font-semibold">{t('charts.empty')}</p>
        <p className="max-w-xs text-sm text-muted-foreground">{t('charts.emptyBody')}</p>
        {emptyAction ? <div className="mt-1">{emptyAction}</div> : null}
      </div>
    )
  } else {
    body = (
      <ErrorBoundary title={title}>
        <Suspense fallback={<ChartSkeleton className={skeletonClassName} />}>{children}</Suspense>
      </ErrorBoundary>
    )
  }

  return (
    <section
      aria-labelledby={headingId}
      className={cn('grid content-start gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-card sm:p-5', className)}
    >
      <div className="grid gap-0.5">
        <h2 id={headingId} className="text-sm font-semibold">
          {title}
        </h2>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {body}
    </section>
  )
}
