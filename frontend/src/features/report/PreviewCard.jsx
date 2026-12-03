import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { TriageSummary } from './TriageSummary.jsx'

/**
 * The live AI preview under the description (spec §7.1.3). Renders nothing
 * when there is no preview (too short, rate limited, failed) — never blocks.
 */
export function PreviewCard({ preview, loading }) {
  const { t } = useTranslation('citizen')
  if (!preview && !loading) return null

  return (
    <section
      aria-live="polite"
      aria-busy={loading}
      aria-label={t('preview.label')}
      className="animate-in fade-in-0 slide-in-from-bottom-2 rounded-xl border border-primary/25 bg-primary-soft/50 p-4 duration-250"
    >
      <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-primary-text uppercase">
        <Sparkles className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        {loading && !preview ? t('preview.loading') : t('preview.title')}
      </p>
      {preview ? (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <TriageSummary
            category={preview.category}
            department={preview.department}
            urgency={preview.urgency}
            provider={preview.provider}
            pending={preview.source === 'fallback'}
          />
          {preview.source === 'fallback' && (
            <p className="mt-2 text-xs text-muted-foreground">{t('preview.fallbackHint')}</p>
          )}
        </div>
      ) : (
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton className="h-5 w-56 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
      )}
    </section>
  )
}
