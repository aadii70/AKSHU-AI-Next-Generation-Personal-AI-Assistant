import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity, Bot, Brain, CalendarDays, Code2, Cpu, FileText, Globe, LayoutDashboard,
  LogOut, Mail, Menu, MessageSquare, Mic, Rocket, Settings, Sparkles, ListTodo, Eye, X,
} from 'lucide-react'
import Avatar from './Avatar'
import { useAuth } from '../context/AuthContext'
import { t, type Lang } from '../lib/i18n'

const NAV = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard, end: true },
  { to: '/chat', key: 'chat', icon: MessageSquare },
  { to: '/voice', key: 'voice', icon: Mic },
  { to: '/memory', key: 'memory', icon: Brain },
  { to: '/vision', key: 'vision', icon: Eye },
  { to: '/computer', key: 'computer', icon: Cpu },
  { to: '/search', key: 'search', icon: Globe },
  { to: '/files', key: 'files', icon: FileText },
  { to: '/tasks', key: 'tasks', icon: ListTodo },
  { to: '/calendar', key: 'calendar', icon: CalendarDays },
  { to: '/email', key: 'email', icon: Mail },
  { to: '/agents', key: 'agents', icon: Bot },
  { to: '/missions', key: 'missions', icon: Rocket },
  { to: '/activity', key: 'activity', icon: Activity },
  { to: '/settings', key: 'settings', icon: Settings },
]

export default function Layout() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const lang: Lang = user?.language || 'en'

  const sidebar = (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center gap-3 px-2">
        <Avatar size="sm" />
        <div>
          <div className="font-display text-lg font-bold leading-none tracking-wider text-white">AKSHU <span className="text-glow-cyan">AI</span></div>
          <div className="mt-1 text-[10px] text-slate-500">{t(lang, 'tagline')}</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {NAV.map(({ to, key, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setOpen(false)}
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{t(lang, key)}</span>
          </NavLink>
        ))}
      </nav>

      <div className="glass-strong flex items-center gap-3 p-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-glow-purple to-glow-blue text-sm font-bold text-white">
          {(user?.name || user?.email || 'U').charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">{user?.name || 'User'}</div>
          <div className="truncate text-xs text-slate-500">{user?.email}</div>
        </div>
        <button onClick={logout} title={t(lang, 'signOut')} className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-white/[0.06] bg-navy-900/60 p-4 backdrop-blur-xl lg:block">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-white/10 bg-navy-900/95 p-4 shadow-2xl">
            <button className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 hover:bg-white/10" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-white/[0.06] bg-navy-950/80 px-4 py-3 backdrop-blur-xl lg:hidden">
          <button onClick={() => setOpen(true)} className="rounded-lg border border-white/10 p-2 text-slate-300">
            <Menu className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2 font-display text-sm font-bold tracking-wider text-white">
            <Sparkles className="h-4 w-4 text-glow-cyan" /> AKSHU AI
          </div>
          <Avatar size="sm" />
        </header>

        <main key={location.pathname} className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export { Code2 }
