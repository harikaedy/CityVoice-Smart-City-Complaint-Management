import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.jsx'
import { NotFound } from './components/NotFound.jsx'
import Landing from './pages/Landing.jsx'
import Submit from './pages/Submit.jsx'
import Confirmation from './pages/Confirmation.jsx'
import Track from './pages/Track.jsx'
import AdminDashboard from './pages/AdminDashboard.jsx'
import './App.css'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Landing />} />
        <Route path="submit" element={<Submit />} />
        <Route path="confirmation" element={<Confirmation />} />
        <Route path="track" element={<Track />} />
        <Route path="admin" element={<AdminDashboard />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
