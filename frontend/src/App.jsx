import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.jsx'
import { NotFound } from './components/NotFound.jsx'
import { Spinner } from './components/Spinner.jsx'
import { RequireAdmin } from './components/auth/RequireAdmin.jsx'
import { RequireAuth } from './components/auth/RequireAuth.jsx'
import Landing from './pages/Landing.jsx'
import Login from './pages/Login.jsx'
import Submit from './pages/Submit.jsx'
import Confirmation from './pages/Confirmation.jsx'
import Track from './pages/Track.jsx'
import MyComplaints from './pages/MyComplaints.jsx'
import './App.css'

// Admin pulls in recharts (~500 kB); split it so citizen pages stay light.
const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'))

function AdminFallback() {
  return (
    <div className="page-loading" role="status">
      <Spinner size={28} />
      <span>Loading dashboard…</span>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {/* Public */}
        <Route index element={<Landing />} />
        <Route path="login" element={<Login />} />

        {/* Signed-in users */}
        <Route element={<RequireAuth />}>
          <Route path="submit" element={<Submit />} />
          <Route path="confirmation" element={<Confirmation />} />
          <Route path="track" element={<Track />} />
          <Route path="my-complaints" element={<MyComplaints />} />

          {/* Admins */}
          <Route
            path="admin"
            element={
              <RequireAdmin>
                <Suspense fallback={<AdminFallback />}>
                  <AdminDashboard />
                </Suspense>
              </RequireAdmin>
            }
          />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
