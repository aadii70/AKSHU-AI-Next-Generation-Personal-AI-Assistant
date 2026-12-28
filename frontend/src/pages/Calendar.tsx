import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Plus, Trash2 } from 'lucide-react'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

interface Ev { id: number; title: string; description: string; location: string; start_at: string; end_at: string | null }

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function Calendar() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [events, setEvents] = useState<Ev[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [loc, setLoc] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')

  async function load() {
    setLoading(true); setError('')
    try { setEvents(await api('/productivity/events')) } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (title.trim().length < 1 || !start) return
    try {
      const ev = await api<Ev>('/productivity/events', { method: 'POST', json: {
        title: title.trim(), description: desc.trim(), location: loc.trim(), start_at: new Date(start).toISOString(), end_at: end ? new Date(end).toISOString() : null,
      } })
      setEvents((x) => [...x, ev].sort((a, b) => a.start_at.localeCompare(b.start_at)))
      setTitle(''); setDesc(''); setLoc(''); setStart(''); setEnd('')
    } catch (e) { setError(errorMessage(e)) }
  }

  async function remove(id: number) {
    try { await api(`/productivity/events/${id}`, { method: 'DELETE' }); setEvents((x) => x.filter((i) => i.id !== id)) }
    catch (e) { setError(errorMessage(e)) }
  }

  const byDay = useMemo(() => {
    const m: Record<string, Ev[]> = {}
    for (const ev of events) {
      const d = new Date(ev.start_at)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      ;(m[key] ||= []).push(ev)
    }
    return m
  }, [events])

  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const startOffset = (first.getDay() + 6) % 7
    const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
    const out: { date: Date | null; key: string }[] = []
    for (let i = 0; i < startOffset; i++) out.push({ date: null, key: `b${i}` })
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(cursor.getFullYear(), cursor.getMonth(), d)
      out.push({ date, key: `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` })
    }
    return out
  }, [cursor])

  const today = new Date()
  const isToday = (d: Date) => d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()
  const monthLabel = cursor.toLocaleString(undefined, { month: 'long', year: 'numeric' })
  const upcoming = events.filter((e) => new Date(e.start_at).getTime() >= Date.now() - 3600_000).slice(0, 8)

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'calendar')} subtitle="Plan events, see your month at a glance, and check what is coming next." icon={<CalendarDays className="h-5 w-5" />} />
      <ErrorBox message={error} />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card
          title={monthLabel}
          icon={<CalendarDays className="h-4 w-4 text-glow-cyan" />}
          right={
            <div className="flex gap-1">
              <button className="btn-ghost px-2" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft className="h-4 w-4" /></button>
              <button className="btn-ghost text-xs" onClick={() => { const n = new Date(); setCursor(new Date(n.getFullYear(), n.getMonth(), 1)) }}>Today</button>
              <button className="btn-ghost px-2" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight className="h-4 w-4" /></button>
            </div>
          }
        >
          {loading ? <Spinner /> : (
            <div className="grid grid-cols-7 gap-1.5">
              {WD.map((w) => <div key={w} className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">{w}</div>)}
              {cells.map(({ date, key }) => {
                const evs = byDay[key] || []
                return (
                  <div key={key} className={`min-h-[76px] rounded-xl border p-1.5 ${!date ? 'border-transparent' : isToday(date) ? 'border-glow-cyan/50 bg-glow-cyan/[0.06] shadow-[0_0_18px_rgba(34,211,238,0.12)]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
                    {date && (
                      <>
                        <span className={`text-[11px] ${isToday(date) ? 'font-bold text-glow-cyan' : 'text-slate-400'}`}>{date.getDate()}</span>
                        <div className="mt-1 space-y-0.5">
                          {evs.slice(0, 2).map((ev) => (
                            <p key={ev.id} className="truncate rounded bg-glow-purple/25 px-1 text-[10px] text-glow-purple" title={ev.title}>{ev.title}</p>
                          ))}
                          {evs.length > 2 && <p className="text-[10px] text-slate-500">+{evs.length - 2} more</p>}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Add an event" icon={<Plus className="h-4 w-4 text-glow-cyan" />}>
            <form onSubmit={add} className="space-y-3">
              <div><span className="label">Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Team meeting" required /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><span className="label">Start</span><input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} required /></div>
                <div><span className="label">End (optional)</span><input type="datetime-local" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
              </div>
              <div><span className="label">Location (optional)</span><input className="input" value={loc} onChange={(e) => setLoc(e.target.value)} maxLength={200} /></div>
              <div><span className="label">Notes (optional)</span><textarea className="input min-h-[60px]" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} /></div>
              <button className="btn-primary w-full" disabled={title.trim().length < 1 || !start}><Plus className="h-4 w-4" /> Add event</button>
            </form>
          </Card>

          <Card title="Upcoming events" icon={<Clock className="h-4 w-4 text-glow-purple" />}>
            {loading ? <Spinner /> : upcoming.length === 0 ? <EmptyState title="No upcoming events" hint="Add an event to see it here." icon={<CalendarDays className="h-6 w-6" />} /> : (
              <ul className="space-y-2">
                {upcoming.map((ev) => (
                  <li key={ev.id} className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-200">{ev.title}</p>
                      <p className="mt-0.5 text-xs text-glow-cyan">{new Date(ev.start_at).toLocaleString()}{ev.end_at ? ` – ${new Date(ev.end_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
                      {ev.location && <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500"><MapPin className="h-3 w-3" /> {ev.location}</p>}
                      {ev.description && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-400">{ev.description}</p>}
                    </div>
                    <button onClick={() => remove(ev.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
