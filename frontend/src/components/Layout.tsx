import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity, Bell, Bot, Brain, ChevronRight, Code2, Cpu, FileText, Flower2, Globe, LayoutDashboard,
  LogOut, Mail, Menu, MessageSquare, Mic, Power, Rocket, Settings, Sparkles, ListTodo, Eye, X,
} from 'lucide-react'
import Avatar from './Avatar'
import { useAuth } from '../context/AuthContext'
import { t, type Lang, SPEECH_LOCALE } from '../lib/i18n'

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
  { to: '/email', key: 'email', icon: Mail },
  { to: '/agents', key: 'agents', icon: Bot },
  { to: '/missions', key: 'missions', icon: Rocket },
  { to: '/activity', key: 'activity', icon: Activity },
  { to: '/settings', key: 'settings', icon: Settings },
]

export default function Layout() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(new Date())
  const location = useLocation()
  const lang: Lang = user?.language || 'en'

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

  const locale = SPEECH_LOCALE[lang]
  const timeStr = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

  const sidebar = (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center gap-3 px-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-glow-cyan/30 bg-gradient-to-br from-glow-purple/40 to-glow-cyan/20 text-glow-cyan shadow-[0_0_24px_rgba(34,211,238,0.35)]">
          <Flower2 className="h-5 w-5" />
        </span>
        <div>
          <div className="font-display text-xl font-bold leading-none tracking-wider text-white">AKSHU <span className="text-glow-cyan">AI</span></div>
          <div className="mt-1.5 text-[10px] uppercase tracking-[0.18em] text-slate-400">{t(lang, 'jervisEdition')}</div>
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

      <NavLink to="/settings" onClick={() => setOpen(false)} className="glass-strong flex items-center gap-3 p-3 transition hover:border-glow-cyan/30">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-glow-purple to-glow-blue text-sm font-bold text-white">
          {(user?.name || user?.email || 'U').charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">{user?.name || 'User'}</div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> {t(lang, 'online')}
          </div>
        </div>
        <ChevronRight className="h-4 w-4 text-slate-400" />
      </NavLink>
    </div>
  )

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-glow-cyan/10 bg-navy-900/70 p-4 backdrop-blur-xl lg:block">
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
          <div className="flex items-center gap-2">
            <button onClick={logout} title={t(lang, 'signOut')} className="rounded-lg border border-white/10 p-2 text-slate-300">
              <Power className="h-4 w-4" />
            </button>
            <Avatar size="sm" />
          </div>
        </header>

        {/* Desktop top bar */}
        <header className="sticky top-0 z-20 hidden items-center justify-end gap-3 border-b border-glow-cyan/10 bg-navy-950/70 px-8 py-2.5 backdrop-blur-xl lg:flex">
          <div className="mr-1 text-right leading-tight">
            <div className="font-display text-lg font-bold text-white">{timeStr}</div>
            <div className="text-[11px] text-slate-400">{dateStr}</div>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-blink" /> {t(lang, 'online')}
          </div>
          <NavLink to="/activity" title={t(lang, 'activity')} className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white">
            <Bell className="h-4 w-4" />
          </NavLink>
          <NavLink to="/settings" title={t(lang, 'settings')} className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white">
            <Settings className="h-4 w-4" />
          </NavLink>
          <button onClick={logout} title={t(lang, 'signOut')} className="rounded-lg p-2 text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-300">
            <Power className="h-4 w-4" />
          </button>
        </header>

        <main key={location.pathname} className="mx-auto w-full max-w-[1500px] flex-1 p-4 sm:p-6 lg:px-6 lg:py-5">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export { Code2, LogOut }
