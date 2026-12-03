import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.jsx'
import { NotFound } from './components/NotFound.jsx'
import { Spinner } from './components/Spinner.jsx'
import Landing from './pages/Landing.jsx'
import Submit from './pages/Submit.jsx'
import Confirmation from './pages/Confirmation.jsx'
import Track from './pages/Track.jsx'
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
        <Route index element={<Landing />} />
        <Route path="submit" element={<Submit />} />
        <Route path="confirmation" element={<Confirmation />} />
        <Route path="track" element={<Track />} />
        <Route
          path="admin"
          element={
            <Suspense fallback={<AdminFallback />}>
              <AdminDashboard />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
