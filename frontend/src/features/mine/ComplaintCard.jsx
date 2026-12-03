import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime, formatRelative } from '@/lib/format.js'
import { categoryLabel, statusLabel, statusTone } from '@/lib/labels.js'
import { UrgencyBadge } from '@/features/report/TriageSummary.jsx'

/** One complaint in Mine and Home's "Your complaints" (spec §7.2). */
export function ComplaintCard({ complaint }) {
  const { t, i18n } = useTranslation('citizen')
  const summary = complaint.aiSummary || complaint.description || ''

  return (
    <Link
      to={`/mine/${encodeURIComponent(complaint.ticketId)}`}
      className="group grid gap-2 rounded-xl border bg-card p-4 shadow-card transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:border-ring"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-sm font-semibold">{complaint.ticketId}</span>
        <span className="flex items-center gap-2">
          <Badge variant={statusTone(complaint.status)}>{statusLabel(t, complaint.status)}</Badge>
          <ChevronRight
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </span>
      </div>
      {summary && <p className="line-clamp-2 text-sm text-foreground/90">{summary}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        {complaint.category && <span className="font-medium text-foreground/80">{categoryLabel(t, complaint.category)}</span>}
        <UrgencyBadge urgency={complaint.urgency} />
        {complaint.triage?.pending && <Badge variant="neutral">{t('triage.pending')}</Badge>}
        {complaint.createdAt && (
          <time
            dateTime={complaint.createdAt}
            title={formatDateTime(complaint.createdAt, i18n.language)}
            className="ml-auto"
          >
            {formatRelative(complaint.createdAt, i18n.language)}
          </time>
        )}
      </div>
    </Link>
  )
}

export function ComplaintCardSkeleton() {
  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4" aria-hidden="true">
      <div className="flex justify-between">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
      <div className="flex gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-14 rounded-full" />
      </div>
    </div>
  )
}
