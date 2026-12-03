import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/page'
import { ComplaintWorkspace } from './ComplaintWorkspace.jsx'
import { useWorkspaceParams } from './use-workspace-params.js'

/**
 * /admin/complaints — the full-height table with filters, search, sort,
 * pagination and the drawer. On desktop the table scrolls inside the viewport
 * (100dvh − the 56 px top bar − main's 24 px padding top and bottom).
 */
export default function ComplaintsPage() {
  const { t } = useTranslation('official')
  const params = useWorkspaceParams()

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-3.5rem-3rem)]">
      <PageHeader title={t('complaints.title')} description={t('complaints.description')} />
      <ComplaintWorkspace params={params} title={t('complaints.tableTitle')} fullHeight />
    </div>
  )
}
