import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Megaphone } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Logo mark + wordmark. `compact` shows the mark only (collapsed sidebar). */
export function Brand({ to = '/', compact = false, className }) {
  const { t } = useTranslation('common')
  return (
    <Link
      to={to}
      aria-label={t('app.homeLink')}
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-lg pr-1 font-semibold tracking-tight', className)}
    >
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-primary-gradient text-primary-gradient-foreground shadow-glow"
      >
        <Megaphone className="size-4" strokeWidth={2} />
      </span>
      {!compact && (
        <span lang="en" className="text-[15px]">
          {t('app.name')}
        </span>
      )}
    </Link>
  )
}
