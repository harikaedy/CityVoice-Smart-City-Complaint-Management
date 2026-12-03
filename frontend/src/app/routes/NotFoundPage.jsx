import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Compass } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/page'

export default function NotFoundPage() {
  const { t } = useTranslation('common')
  return (
    <div className="mx-auto grid max-w-lg gap-6 py-8">
      <h1 className="sr-only">{t('errors.notFoundTitle')}</h1>
      <EmptyState
        icon={Compass}
        title={t('errors.notFoundTitle')}
        description={t('errors.notFoundBody')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild variant="primary">
              <Link to="/">{t('actions.goHome')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/mine">{t('nav.mine')}</Link>
            </Button>
          </div>
        }
      />
    </div>
  )
}
