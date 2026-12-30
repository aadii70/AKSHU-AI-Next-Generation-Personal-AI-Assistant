import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { useAuth } from './context/AuthContext'
import { Spinner } from './components/ui'
import Dashboard from './pages/Dashboard'
import Chat from './pages/Chat'
import Voice from './pages/Voice'
import Memory from './pages/Memory'
import Vision from './pages/Vision'
import Computer from './pages/Computer'
import Search from './pages/Search'
import Files from './pages/Files'
import Tasks from './pages/Tasks'
import Calendar from './pages/Calendar'
import Email from './pages/Email'
import Agents from './pages/Agents'
import Missions from './pages/Missions'
import Activity from './pages/Activity'
import Settings from './pages/Settings'

export default function App() {
  const { user, ready } = useAuth()

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Starting AKSHU AI…" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <Spinner label="Connecting to AKSHU AI…" />
        <p className="text-xs text-slate-500">Start the backend server on port 8000, then reload this page.</p>
        <button className="btn-ghost text-xs" onClick={() => location.reload()}>Reload</button>
      </div>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/voice" element={<Voice />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/vision" element={<Vision />} />
        <Route path="/computer" element={<Computer />} />
        <Route path="/search" element={<Search />} />
        <Route path="/files" element={<Files />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/email" element={<Email />} />
        <Route path="/agents" element={<Agents />} />
        <Route path="/missions" element={<Missions />} />
        <Route path="/activity" element={<Activity />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
