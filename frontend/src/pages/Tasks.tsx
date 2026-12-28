import { useEffect, useState } from 'react'
import { Bell, CheckCircle2, Circle, Clock, ListTodo, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Card, EmptyState, ErrorBox, Markdown, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

interface Task { id: number; title: string; description: string; status: string; priority: string; due_at: string | null }
interface Reminder { id: number; title: string; remind_at: string; done: boolean }

export default function Tasks() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [tasks, setTasks] = useState<Task[]>([])
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [priority, setPriority] = useState('medium')
  const [due, setDue] = useState('')
  const [remTitle, setRemTitle] = useState('')
  const [remAt, setRemAt] = useState('')
  const [summary, setSummary] = useState('')
  const [sumBusy, setSumBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [tk, rm] = await Promise.all([api('/productivity/tasks'), api('/productivity/reminders')])
      setTasks(tk); setReminders(rm)
    } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  async function addTask(e: React.FormEvent) {
    e.preventDefault()
    if (title.trim().length < 1) return
    try {
      const tk = await api<Task>('/productivity/tasks', { method: 'POST', json: { title: title.trim(), description: desc.trim(), priority, due_at: due ? new Date(due).toISOString() : null } })
      setTasks((x) => [tk, ...x])
      setTitle(''); setDesc(''); setDue(''); setPriority('medium')
    } catch (e) { setError(errorMessage(e)) }
  }

  async function setStatus(tk: Task, status: string) {
    try {
      const updated = await api<Task>(`/productivity/tasks/${tk.id}`, { method: 'PUT', json: { status } })
      setTasks((x) => x.map((i) => (i.id === tk.id ? updated : i)))
    } catch (e) { setError(errorMessage(e)) }
  }

  async function removeTask(id: number) {
    try { await api(`/productivity/tasks/${id}`, { method: 'DELETE' }); setTasks((x) => x.filter((i) => i.id !== id)) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function addReminder(e: React.FormEvent) {
    e.preventDefault()
    if (remTitle.trim().length < 1 || !remAt) return
    try {
      const r = await api<Reminder>('/productivity/reminders', { method: 'POST', json: { title: remTitle.trim(), remind_at: new Date(remAt).toISOString() } })
      setReminders((x) => [...x, r].sort((a, b) => a.remind_at.localeCompare(b.remind_at)))
      setRemTitle(''); setRemAt('')
    } catch (e) { setError(errorMessage(e)) }
  }

  async function togReminder(r: Reminder) {
    try {
      const u = await api<Reminder>(`/productivity/reminders/${r.id}`, { method: 'PUT', json: { done: !r.done } })
      setReminders((x) => x.map((i) => (i.id === r.id ? u : i)))
    } catch (e) { setError(errorMessage(e)) }
  }

  async function removeReminder(id: number) {
    try { await api(`/productivity/reminders/${id}`, { method: 'DELETE' }); setReminders((x) => x.filter((i) => i.id !== id)) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function makeSummary() {
    setSumBusy(true); setError(''); setSummary('')
    try {
      const res = await api<{ summary: string }>('/productivity/summary')
      setSummary(res.summary)
    } catch (e) { setError(errorMessage(e)) } finally { setSumBusy(false) }
  }

  function nextStatus(s: string) { return s === 'pending' ? 'in_progress' : s === 'in_progress' ? 'done' : 'pending' }
  const prioColor: Record<string, string> = { high: 'text-rose-300 border-rose-400/30 bg-rose-500/10', medium: 'text-amber-200 border-amber-400/30 bg-amber-400/10', low: 'text-emerald-200 border-emerald-400/30 bg-emerald-400/10' }

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'tasks')} subtitle="Tasks, reminders and your daily plan — all in one place." icon={<ListTodo className="h-5 w-5" />} />

      <ErrorBox message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="Add a task" icon={<Plus className="h-4 w-4 text-glow-cyan" />}>
          <form onSubmit={addTask} className="space-y-3">
            <div>
              <span className="label">Task</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Prepare the project report" required />
            </div>
            <div>
              <span className="label">Details (optional)</span>
              <textarea className="input min-h-[70px]" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="label">Priority</span>
                <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                </select>
              </div>
              <div>
                <span className="label">Due (optional)</span>
                <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
            </div>
            <button className="btn-primary w-full" disabled={title.trim().length < 1}><Plus className="h-4 w-4" /> Add task</button>
          </form>

          <hr className="my-5 border-white/10" />

          <h3 className="card-title mb-3"><Bell className="h-4 w-4 text-glow-purple" /> Add a reminder</h3>
          <form onSubmit={addReminder} className="space-y-3">
            <div>
              <span className="label">Remind me to</span>
              <input className="input" value={remTitle} onChange={(e) => setRemTitle(e.target.value)} maxLength={200} placeholder="e.g. Call the doctor" />
            </div>
            <div className="flex gap-2">
              <input type="datetime-local" className="input" value={remAt} onChange={(e) => setRemAt(e.target.value)} />
              <button className="btn-primary shrink-0 text-xs" disabled={remTitle.trim().length < 1 || !remAt}>Add</button>
            </div>
          </form>
        </Card>

        <div className="space-y-6">
          <Card title={`Tasks (${tasks.length})`} icon={<ListTodo className="h-4 w-4 text-glow-cyan" />}>
            {loading ? <Spinner /> : tasks.length === 0 ? <EmptyState title="No tasks yet" hint="Add your first task on the left." icon={<ListTodo className="h-6 w-6" />} /> : (
              <ul className="space-y-2">
                {tasks.map((tk) => (
                  <li key={tk.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                    <div className="flex items-start gap-3">
                      <button onClick={() => setStatus(tk, nextStatus(tk.status))} className="mt-0.5 text-slate-400 hover:text-glow-cyan" title="Change status">
                        {tk.status === 'done' ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : tk.status === 'in_progress' ? <Clock className="h-5 w-5 text-amber-300" /> : <Circle className="h-5 w-5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-medium ${tk.status === 'done' ? 'text-slate-500 line-through' : 'text-slate-200'}`}>{tk.title}</p>
                        {tk.description && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-400">{tk.description}</p>}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="chip">{tk.status.replace('_', ' ')}</span>
                          <span className={`chip border ${prioColor[tk.priority] || ''}`}>{tk.priority}</span>
                          {tk.due_at && <span className="chip">due {new Date(tk.due_at).toLocaleString()}</span>}
                        </div>
                      </div>
                      <button onClick={() => removeTask(tk.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={`Reminders (${reminders.length})`} icon={<Bell className="h-4 w-4 text-glow-purple" />}>
            {loading ? <Spinner /> : reminders.length === 0 ? <EmptyState title="No reminders" hint="Set a reminder to stay on time." icon={<Bell className="h-6 w-6" />} /> : (
              <ul className="space-y-2">
                {reminders.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                    <button onClick={() => togReminder(r)} className="flex min-w-0 items-center gap-3 text-left">
                      {r.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" /> : <Clock className="h-5 w-5 shrink-0 text-amber-300" />}
                      <div className="min-w-0">
                        <p className={`truncate text-sm ${r.done ? 'text-slate-500 line-through' : 'text-slate-200'}`}>{r.title}</p>
                        <p className="text-[11px] text-slate-500">{new Date(r.remind_at).toLocaleString()}</p>
                      </div>
                    </button>
                    <button onClick={() => removeReminder(r.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card
        title="Daily plan summary"
        icon={<Sparkles className="h-4 w-4 text-glow-cyan" />}
        right={<button onClick={makeSummary} className="btn-primary text-xs" disabled={sumBusy}>{sumBusy ? 'Thinking…' : 'Generate summary'}</button>}
      >
        {sumBusy ? <Spinner label="AKSHU is planning your day…" /> : summary ? <Markdown content={summary} /> : (
          <p className="text-xs text-slate-500">AKSHU can turn your open tasks, reminders and events into a short plan with top priorities. Needs an AI key on the server.</p>
        )}
      </Card>
    </div>
  )
}
