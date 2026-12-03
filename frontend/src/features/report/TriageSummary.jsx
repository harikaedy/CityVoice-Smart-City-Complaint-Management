import { useTranslation } from 'react-i18next'
import { Building2, Clock3, Sparkles, Tag } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { categoryLabel, departmentLabel, urgencyLabel, urgencyTone } from '@/lib/labels.js'

/** "groq" -> "Groq". Provider names are brand names, so they aren't translated. */
function providerName(provider) {
  if (typeof provider !== 'string' || !provider) return ''
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

export function UrgencyBadge({ urgency, className }) {
  const { t } = useTranslation('citizen')
  if (!urgency) return null
  const tone = urgencyTone(urgency)
  return (
    <Badge variant={tone} className={className}>
      <span
        aria-hidden="true"
        className={
          tone === 'critical'
            ? 'size-1.5 rounded-full bg-critical'
            : tone === 'warning'
              ? 'size-1.5 rounded-full bg-warning'
              : 'size-1.5 rounded-full bg-success'
        }
      />
      {urgencyLabel(t, urgency)}
    </Badge>
  )
}

/**
 * Category · department · urgency · provider, shared by the live preview, the
 * success card and the detail view. `pending` shows "AI triage pending".
 */
export function TriageSummary({ category, department, urgency, provider, pending, summary }) {
  const { t } = useTranslation('citizen')
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
          <Tag className="size-4 text-primary-text" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">{t('triage.category')}: </span>
          {categoryLabel(t, category) || t('triage.unknown')}
        </span>
        <UrgencyBadge urgency={urgency} />
        {pending ? (
          <Badge variant="neutral">
            <Clock3 aria-hidden="true" />
            {t('triage.pending')}
          </Badge>
        ) : provider ? (
          <Badge variant="primary">
            <Sparkles aria-hidden="true" />
            {t('triage.via', { provider: providerName(provider) })}
          </Badge>
        ) : null}
      </div>
      {department && (
        <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <Building2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">{t('triage.department')}: </span>
          {t('triage.routedTo', { department: departmentLabel(t, department) })}
        </p>
      )}
      {summary && (
        <p className="text-sm text-foreground/90" lang="en">
          {summary}
        </p>
      )}
    </div>
  )
}
