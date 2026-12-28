import { useEffect, useState } from 'react'
import { Mail, Pencil, Send, Sparkles, Trash2, X } from 'lucide-react'
import { Card, EmptyState, ErrorBox, Notice, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

interface Draft { id: number; to: string; subject: string; body: string; status: string; created_at: string }

export default function Email() {
  const { user, refresh } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [instruction, setInstruction] = useState('')
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [tone, setTone] = useState('professional')
  const [draftLang, setDraftLang] = useState<'auto' | Lang>('auto')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [edit, setEdit] = useState({ to: '', subject: '', body: '' })
  const [sendingId, setSendingId] = useState<number | null>(null)

  async function load() {
    setLoading(true); setError('')
    try { setDrafts(await api('/productivity/emails')) } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  async function makeDraft(e: React.FormEvent) {
    e.preventDefault()
    if (instruction.trim().length < 3 || busy) return
    setBusy(true); setError('')
    try {
      const d = await api<Draft>('/productivity/emails/draft', { method: 'POST', json: { instruction: instruction.trim(), to: to.trim(), subject: subject.trim(), tone, language: draftLang } })
      setDrafts((x) => [d, ...x])
      setInstruction(''); setTo(''); setSubject('')
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  function startEdit(d: Draft) { setEditing(d.id); setEdit({ to: d.to, subject: d.subject, body: d.body }) }

  async function saveEdit(id: number) {
    try {
      const d = await api<Draft>(`/productivity/emails/${id}`, { method: 'PUT', json: edit })
      setDrafts((x) => x.map((i) => (i.id === id ? d : i)))
      setEditing(null)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function remove(id: number) {
    try { await api(`/productivity/emails/${id}`, { method: 'DELETE' }); setDrafts((x) => x.filter((i) => i.id !== id)) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function send(d: Draft) {
    if (!window.confirm(`Send this email to ${d.to || '(no recipient)'}?\n\nSubject: ${d.subject || '(no subject)'}`)) return
    setSendingId(d.id); setError('')
    try {
      const u = await api<Draft>(`/productivity/emails/${d.id}/send`, { method: 'POST', json: { confirm: true } })
      setDrafts((x) => x.map((i) => (i.id === d.id ? u : i)))
      refresh()
    } catch (e) { setError(errorMessage(e)) } finally { setSendingId(null) }
  }

  const canSend = !!user?.permissions?.email_send

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'email')} subtitle="Ask AKSHU to write an email, edit it, and send it only after you confirm." icon={<Mail className="h-5 w-5" />} />
      <ErrorBox message={error} />
      {!canSend && <Notice>Email sending is off. Turn on “Send emails” in Settings to enable the send button. Drafts still work.</Notice>}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Card title="Write a new email" icon={<Sparkles className="h-4 w-4 text-glow-cyan" />}>
          <form onSubmit={makeDraft} className="space-y-3">
            <div>
              <span className="label">What is the email about?</span>
              <textarea className="input min-h-[110px]" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={3000} placeholder="e.g. Tell my manager I will be late by 30 minutes because of traffic. Keep it polite." required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><span className="label">To (optional)</span><input className="input" value={to} onChange={(e) => setTo(e.target.value)} maxLength={255} placeholder="name@example.com" /></div>
              <div><span className="label">Subject (optional)</span><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={255} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="label">Tone</span>
                <select className="input" value={tone} onChange={(e) => setTone(e.target.value)}>
                  {['professional', 'friendly', 'formal', 'short', 'apologetic', 'thankful'].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <span className="label">Language</span>
                <select className="input" value={draftLang} onChange={(e) => setDraftLang(e.target.value as any)}>
                  <option value="auto">Auto</option>
                  {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
                </select>
              </div>
            </div>
            <button className="btn-primary w-full" disabled={busy || instruction.trim().length < 3}><Sparkles className="h-4 w-4" /> {busy ? 'Writing…' : 'Write draft'}</button>
          </form>
          <p className="mt-3 text-[11px] text-slate-500">Drafts are saved. Nothing is sent until you click Send and confirm.</p>
        </Card>

        <Card title={`Drafts (${drafts.length})`} icon={<Mail className="h-4 w-4 text-glow-purple" />}>
          {loading ? <Spinner /> : drafts.length === 0 ? <EmptyState title="No drafts yet" hint="Describe the email on the left to get a draft." icon={<Mail className="h-6 w-6" />} /> : (
            <ul className="space-y-3">
              {drafts.map((d) => (
                <li key={d.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  {editing === d.id ? (
                    <div className="space-y-2">
                      <input className="input" placeholder="To" value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} />
                      <input className="input" placeholder="Subject" value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
                      <textarea className="input min-h-[150px] font-mono text-xs" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                      <div className="flex gap-2">
                        <button onClick={() => saveEdit(d.id)} className="btn-primary text-xs">Save changes</button>
                        <button onClick={() => setEditing(null)} className="btn-ghost text-xs">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-200">{d.subject || '(no subject)'}</p>
                          <p className="text-xs text-slate-400">To: {d.to || '—'}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className={`chip ${d.status === 'sent' ? 'border-emerald-400/30 text-emerald-200' : ''}`}>{d.status}</span>
                          <button onClick={() => startEdit(d)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                          <button onClick={() => remove(d.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-xs leading-relaxed text-slate-300">{d.body}</p>
                      {d.status !== 'sent' && (
                        <div className="mt-2 flex justify-end">
                          <button onClick={() => send(d)} disabled={!canSend || sendingId === d.id} className="btn-primary text-xs disabled:opacity-40" title={canSend ? '' : 'Enable Send emails in Settings'}>
                            <Send className="h-3.5 w-3.5" /> {sendingId === d.id ? 'Sending…' : 'Send email'}
                          </button>
                        </div>
                      )}
                    </>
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
