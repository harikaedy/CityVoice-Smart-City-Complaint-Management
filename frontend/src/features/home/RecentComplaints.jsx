import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import { listMyComplaints } from '@/api/client.js'
import { useResource } from '@/features/complaint/use-resource.js'
import { ComplaintCard, ComplaintCardSkeleton } from '@/features/mine/ComplaintCard.jsx'

/** The latest 3 of the signed-in citizen's complaints. */
export default function RecentComplaints({ userId }) {
  const { t } = useTranslation('citizen')
  const recent = useResource(`home-mine:${userId}`, () => listMyComplaints({ limit: 3 }))
  const items = recent.data?.items ?? []

  return (
    <section aria-labelledby="home-recent-title" className="grid content-start gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="home-recent-title" className="text-base font-semibold">
          {t('home.recent.title')}
        </h2>
        <Link
          to="/mine"
          className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-medium text-primary-text underline-offset-4 hover:underline sm:min-h-8"
        >
          {t('home.recent.seeAll')}
          <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </div>
      {recent.status === 'loading' || recent.status === 'idle' ? (
        <div className="grid gap-3">
          <ComplaintCardSkeleton />
          <ComplaintCardSkeleton />
        </div>
      ) : recent.status === 'error' ? (
        <div className="grid justify-items-start gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          {t('home.recent.error')}
          <button
            type="button"
            onClick={() => recent.reload()}
            className="min-h-11 font-medium text-primary-text underline-offset-4 hover:underline sm:min-h-8"
          >
            {t('actions.retry', { ns: 'common' })}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{t('home.recent.empty')}</p>
      ) : (
        <ul className="grid gap-3">
          {items.map((complaint) => (
            <li key={complaint.ticketId}>
              <ComplaintCard complaint={complaint} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

