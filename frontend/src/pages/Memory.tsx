import { useEffect, useState } from 'react'
import { Brain, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

interface Mem { id: number; content: string; category: string; source: string; created_at: string }

export default function Memory() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [items, setItems] = useState<Mem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState('general')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try { setItems(await api('/memories')) } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (content.trim().length < 2) return
    setBusy(true)
    setError('')
    try {
      const m = await api<Mem>('/memories', { method: 'POST', json: { content: content.trim(), category } })
      setItems((x) => [m, ...x])
      setContent('')
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  async function saveEdit(id: number) {
    if (editText.trim().length < 2) return
    try {
      const m = await api<Mem>(`/memories/${id}`, { method: 'PUT', json: { content: editText.trim() } })
      setItems((x) => x.map((i) => (i.id === id ? m : i)))
      setEditing(null)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function remove(id: number) {
    try {
      await api(`/memories/${id}`, { method: 'DELETE' })
      setItems((x) => x.filter((i) => i.id !== id))
    } catch (e) { setError(errorMessage(e)) }
  }

  async function clearAll() {
    if (!window.confirm('Delete ALL memories? This cannot be undone.')) return
    try {
      await api('/memories', { method: 'DELETE' })
      setItems([])
    } catch (e) { setError(errorMessage(e)) }
  }

  async function semanticSearch(e: React.FormEvent) {
    e.preventDefault()
    if (!q.trim()) { load(); return }
    setLoading(true)
    setError('')
    try { setItems(await api(`/memories/search?q=${encodeURIComponent(q.trim())}`)) }
    catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }

  const filtered = q && !loading ? items : items

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(lang, 'memory')}
        subtitle="AKSHU remembers what you approve. View, edit or delete any memory."
        icon={<Brain className="h-5 w-5" />}
        right={items.length > 0 ? <button onClick={clearAll} className="btn-danger text-xs"><Trash2 className="h-3.5 w-3.5" /> Delete all</button> : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Add a memory" icon={<Plus className="h-4 w-4 text-glow-cyan" />}>
          <form onSubmit={add} className="space-y-3">
            <div>
              <span className="label">What should AKSHU remember?</span>
              <textarea className="input min-h-[90px] resize-y" value={content} onChange={(e) => setContent(e.target.value)} maxLength={1000} placeholder="e.g. I prefer morning meetings. My favourite food is poha." required />
            </div>
            <div>
              <span className="label">Category</span>
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {['general', 'preference', 'work', 'personal', 'health', 'contact'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <button className="btn-primary w-full" disabled={busy || content.trim().length < 2}><Plus className="h-4 w-4" /> Save memory</button>
          </form>
          <p className="mt-3 text-xs text-slate-500">
            In chat, start a message with “Remember that …”, “Yaad rakho …”, “याद रखो …” or “लक्षात ठेवा …” to save a memory.
          </p>
        </Card>

        <Card title={`Your memories (${filtered.length})`} icon={<Brain className="h-4 w-4 text-glow-purple" />}>
          <form onSubmit={semanticSearch} className="mb-4 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input className="input pl-9" placeholder="Search memories by meaning…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button className="btn-ghost">Search</button>
            {q && <button type="button" className="btn-ghost px-2" onClick={() => { setQ(''); load() }}><X className="h-4 w-4" /></button>}
          </form>
          <ErrorBox message={error} />
          {loading ? <Spinner /> : filtered.length === 0 ? (
            <EmptyState title="No memories yet" hint="Add a memory on the left, or say “remember that …” in chat." icon={<Brain className="h-6 w-6" />} />
          ) : (
            <ul className="space-y-2">
              {filtered.map((m) => (
                <li key={m.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  {editing === m.id ? (
                    <div className="space-y-2">
                      <textarea className="input min-h-[70px]" value={editText} onChange={(e) => setEditText(e.target.value)} maxLength={1000} />
                      <div className="flex gap-2">
                        <button onClick={() => saveEdit(m.id)} className="btn-primary text-xs">Save</button>
                        <button onClick={() => setEditing(null)} className="btn-ghost text-xs">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="whitespace-pre-wrap text-sm text-slate-200">{m.content}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="chip">{m.category}</span>
                          <span className="chip">from {m.source}</span>
                          <span className="chip">{new Date(m.created_at).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button onClick={() => { setEditing(m.id); setEditText(m.content) }} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => remove(m.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
