import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/page'
import { ReportBox } from './ReportBox.jsx'

/** /report — the same smart box as Home, full-screen (spec §6.1, §7.1). */
export default function ReportPage() {
  const { t } = useTranslation('citizen')
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader title={t('report.pageTitle')} description={t('report.pageLead')} />
      <ReportBox autoFocus />
    </div>
  )
}
