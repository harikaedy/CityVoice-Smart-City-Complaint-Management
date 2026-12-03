import { useTranslation } from 'react-i18next'
import { MapPin } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format.js'
import { categoryLabel, departmentLabel, statusLabel, statusTone, urgencyLabel, urgencyTone } from '@/lib/labels.js'

/**
 * One public complaint. An article, not a link: no public detail page exists yet.
 * Shows only the safe fields the public API sends (no description, photo or owner).
 */
export function PublicComplaintCard({ complaint, near = false }) {
  const { t, i18n } = useTranslation('citizen')
  const { ticketId, category, department, urgency, status, areaName, createdAt, approxLocation, distanceKm } =
    complaint

  let distance = null
  if (near) {
    if (!approxLocation) distance = t('complaintsPage.card.notShared')
    else if (typeof distanceKm === 'number')
      distance = t('complaintsPage.card.distance', { km: formatNumber(distanceKm, i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  }

  return (
    <article aria-label={ticketId} className="grid gap-2 rounded-xl border bg-card p-4 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-sm font-semibold">{ticketId}</span>
        <Badge variant={statusTone(status)}>{statusLabel(t, status)}</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-foreground/90">{categoryLabel(t, category)}</span>
        <Badge variant={urgencyTone(urgency)}>{urgencyLabel(t, urgency)}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">{departmentLabel(t, department)}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <MapPin className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{areaName || t('complaintsPage.card.areaMissing')}</span>
        </span>
        {distance && <span className="font-medium text-foreground/80">{distance}</span>}
        {createdAt && (
          <time dateTime={createdAt} title={formatDateTime(createdAt, i18n.language)} className="ml-auto">
            {formatRelative(createdAt, i18n.language)}
          </time>
        )}
      </div>
    </article>
  )
}

export function PublicComplaintSkeleton() {
  return (
    <div className="grid gap-2.5 rounded-xl border bg-card p-4" aria-hidden="true">
      <div className="flex justify-between">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-5 w-14 rounded-full" />
      </div>
      <Skeleton className="h-3 w-40" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  )
}
