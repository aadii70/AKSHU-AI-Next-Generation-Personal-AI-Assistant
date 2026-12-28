import { useEffect, useState } from 'react'
import { Activity as ActivityIcon, AlertTriangle, Brain, ListTodo, RefreshCw, Trash2 } from 'lucide-react'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

interface Item { id: number; module: string; action: string; detail: string | null; status: string; created_at: string }
interface Stats { activities: number; memories: number; open_tasks: number; errors: number }

const MODULES = ['', 'chat', 'voice', 'vision', 'memory', 'files', 'productivity', 'calendar', 'email', 'automation', 'agent', 'search', 'settings', 'auth']

export default function Activity() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [items, setItems] = useState<Item[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [module, setModule] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load(mod = module) {
    setLoading(true); setError('')
    try {
      const q = mod ? `?module=${encodeURIComponent(mod)}&limit=200` : '?limit=200'
      const [rows, st] = await Promise.all([api(`/activity${q}`), api('/activity/stats')])
      setItems(rows); setStats(st)
    } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load(module) }, [module])

  async function clearAll() {
    if (!window.confirm('Delete all activity history? This cannot be undone.')) return
    try { await api('/activity', { method: 'DELETE' }); setItems([]); setStats((s) => s ? { ...s, activities: 0, errors: 0 } : s) }
    catch (e) { setError(errorMessage(e)) }
  }

  const cards = [
    { label: 'Activities', value: stats?.activities ?? '—', icon: <ActivityIcon className="h-4 w-4 text-glow-cyan" /> },
    { label: 'Memories', value: stats?.memories ?? '—', icon: <Brain className="h-4 w-4 text-glow-purple" /> },
    { label: 'Open tasks', value: stats?.open_tasks ?? '—', icon: <ListTodo className="h-4 w-4 text-emerald-300" /> },
    { label: 'Errors', value: stats?.errors ?? '—', icon: <AlertTriangle className="h-4 w-4 text-rose-300" /> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(lang, 'activity')}
        subtitle="A full log of what AKSHU did, so you always stay in control."
        icon={<ActivityIcon className="h-5 w-5" />}
        right={<button onClick={() => load()} className="btn-ghost text-xs"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="glass p-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">{c.icon} {c.label}</div>
            <p className="mt-1 text-2xl font-bold text-white">{c.value}</p>
          </div>
        ))}
      </div>

      <ErrorBox message={error} />

      <Card
        title={`History (${items.length})`}
        icon={<ActivityIcon className="h-4 w-4 text-glow-cyan" />}
        right={
          <div className="flex items-center gap-2">
            <select className="input w-auto px-2 py-1.5 text-xs" value={module} onChange={(e) => setModule(e.target.value)}>
              {MODULES.map((m) => <option key={m} value={m}>{m || 'All modules'}</option>)}
            </select>
            {items.length > 0 && <button onClick={clearAll} className="btn-danger text-xs"><Trash2 className="h-3.5 w-3.5" /> Clear</button>}
          </div>
        }
      >
        {loading ? <Spinner /> : items.length === 0 ? (
          <EmptyState title="No activity yet" hint="Actions you take across AKSHU will appear here." icon={<ActivityIcon className="h-6 w-6" />} />
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {items.map((a) => (
              <li key={a.id} className="flex items-start gap-3 py-2.5">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.status === 'error' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-200">{a.action}{a.detail ? <span className="text-slate-400"> — {a.detail}</span> : null}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    <span className="chip mr-1.5 py-0 text-[10px]">{a.module}</span>
                    {new Date(a.created_at).toLocaleString()}
                    {a.status === 'error' && <span className="ml-2 text-rose-300">failed</span>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
