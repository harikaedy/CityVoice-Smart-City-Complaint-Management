import { Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CitizenShell } from '@/app/shells/CitizenShell.jsx'
import { TrackRedirect } from '@/app/routes/redirects.jsx'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { AuthPending } from '@/components/auth/AuthPending.jsx'
import { RequireAdmin } from '@/components/auth/RequireAdmin.jsx'

/*
 * Routes (spec §6.1, §6.2). Every page is its own lazily loaded chunk; a failed
 * chunk fetch is retried once, then the shell's ErrorBoundary offers a reload.
 * Citizen pages are NOT guarded: Mine / Me show an inline sign-in card.
 * Page files under src/features/* are owned by the Wave 2 lanes.
 */

// Citizen
const HomePage = lazyWithRetry(() => import('@/features/home/HomePage.jsx'))
const ReportPage = lazyWithRetry(() => import('@/features/report/ReportPage.jsx'))
const MinePage = lazyWithRetry(() => import('@/features/mine/MinePage.jsx'))
const PublicComplaintsPage = lazyWithRetry(() => import('@/features/complaints/ComplaintsPage.jsx'))
const ComplaintDetailPage = lazyWithRetry(() => import('@/features/complaint/ComplaintDetailPage.jsx'))
const MePage = lazyWithRetry(() => import('@/features/me/MePage.jsx'))
const SharePage = lazyWithRetry(() => import('@/features/share/SharePage.jsx'))
const LoginPage = lazyWithRetry(() => import('@/app/routes/LoginPage.jsx'))
const NotFoundPage = lazyWithRetry(() => import('@/app/routes/NotFoundPage.jsx'))

// Official workspace (shell + pages + charts stay out of the citizen bundle)
const OfficialShell = lazyWithRetry(() => import('@/app/shells/OfficialShell.jsx'))
const OverviewPage = lazyWithRetry(() => import('@/features/admin/OverviewPage.jsx'))
const ComplaintsPage = lazyWithRetry(() => import('@/features/admin/ComplaintsPage.jsx'))
const AnalyticsPage = lazyWithRetry(() => import('@/features/admin/AnalyticsPage.jsx'))

export default function App() {
  return (
    <Routes>
      <Route element={<CitizenShell />}>
        <Route index element={<HomePage />} />
        <Route path="report" element={<ReportPage />} />
        <Route path="complaints" element={<PublicComplaintsPage />} />
        <Route path="mine" element={<MinePage />} />
        <Route path="mine/:ticketId" element={<ComplaintDetailPage />} />
        <Route path="me" element={<MePage />} />
        <Route path="s/:token" element={<SharePage />} />
        <Route path="login" element={<LoginPage />} />

        {/* Old routes */}
        <Route path="submit" element={<Navigate to="/report" replace />} />
        <Route path="track" element={<TrackRedirect />} />
        <Route path="my-complaints" element={<Navigate to="/mine" replace />} />
        <Route path="confirmation" element={<Navigate to="/mine" replace />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route
        path="admin"
        element={
          <RequireAdmin>
            <ErrorBoundary variant="page">
              <Suspense fallback={<AuthPending />}>
                <OfficialShell />
              </Suspense>
            </ErrorBoundary>
          </RequireAdmin>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="complaints" element={<ComplaintsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  )
}
