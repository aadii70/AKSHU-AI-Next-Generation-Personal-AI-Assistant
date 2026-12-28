import { useEffect, useState } from 'react'
import { Bot, Globe, Play, Sparkles } from 'lucide-react'
import { Card, EmptyState, ErrorBox, Markdown, Notice, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

interface Agent { id: string; name: string; description: string; needs_url: boolean; needs_file: boolean; permission: string | null }
interface FileRec { id: number; filename: string }

const ICONS: Record<string, string> = { assistant: '🤖', research: '🔎', coding: '💻', file: '📄', browser: '🌐', productivity: '📅' }

export default function Agents() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [agents, setAgents] = useState<Agent[]>([])
  const [files, setFiles] = useState<FileRec[]>([])
  const [active, setActive] = useState<Agent | null>(null)
  const [task, setTask] = useState('')
  const [url, setUrl] = useState('')
  const [fileId, setFileId] = useState<number | ''>('')
  const [runLang, setRunLang] = useState<'auto' | Lang>('auto')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ agent: string; answer: string; actions: string[]; sources: any[] } | null>(null)

  useEffect(() => {
    api<Agent[]>('/agents').then(setAgents).catch((e) => setError(errorMessage(e)))
    api<FileRec[]>('/files').then(setFiles).catch(() => {})
  }, [])

  function pick(a: Agent) { setActive(a); setError(''); setResult(null); setTask(''); setUrl('') }

  async function run(e: React.FormEvent) {
    e.preventDefault()
    if (!active || task.trim().length < 2 || busy) return
    if (active.needs_file && !fileId) { setError('Choose a file first.'); return }
    if (active.needs_url && !url.trim()) { setError('Give a URL first.'); return }
    setBusy(true); setError(''); setResult(null)
    try {
      const res = await api('/agents/run', { method: 'POST', json: {
        agent: active.id, task: task.trim(), file_id: active.needs_file ? Number(fileId) : null,
        url: active.needs_url ? url.trim() : null, language: runLang,
      } })
      setResult(res)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'agents')} subtitle="Specialist agents that plan, research, code, read files and browse — each with a clear job." icon={<Bot className="h-5 w-5" />} />
      <ErrorBox message={error} />
      {user && !user.llm_configured && <Notice>No AI key is set on the server. Agents need an LLM key in backend/.env to run.</Notice>}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {agents.map((a) => (
            <button key={a.id} onClick={() => pick(a)} className={`glass p-4 text-left transition hover:border-glow-cyan/30 ${active?.id === a.id ? 'border-glow-cyan/50 shadow-[0_0_24px_rgba(34,211,238,0.15)]' : ''}`}>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-glow-purple/30 to-glow-cyan/20 text-lg">{ICONS[a.id] || '✨'}</div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{a.name}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{a.description}</p>
                  {a.permission && <span className="chip mt-2 inline-block">needs {a.permission} permission</span>}
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="space-y-6">
          <Card title={active ? active.name : 'Choose an agent'} icon={<Play className="h-4 w-4 text-glow-cyan" />}>
            {!active ? (
              <EmptyState title="Pick an agent on the left" hint="Each agent has its own tools and focus." icon={<Bot className="h-6 w-6" />} />
            ) : (
              <form onSubmit={run} className="space-y-3">
                <div>
                  <span className="label">Task for {active.name}</span>
                  <textarea className="input min-h-[100px]" value={task} onChange={(e) => setTask(e.target.value)} maxLength={4000}
                    placeholder={active.id === 'coding' ? 'e.g. Write a Python function that checks if a number is prime.' : active.id === 'research' ? 'e.g. Latest developments in solar energy in India.' : active.id === 'productivity' ? 'e.g. Plan my study schedule for the next 3 days.' : 'Describe what you need…'} required />
                </div>
                {active.needs_url && (
                  <div>
                    <span className="label">Page URL</span>
                    <div className="relative">
                      <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input className="input pl-9" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/article" />
                    </div>
                  </div>
                )}
                {active.needs_file && (
                  <div>
                    <span className="label">File to read</span>
                    <select className="input" value={fileId} onChange={(e) => setFileId(e.target.value ? Number(e.target.value) : '')}>
                      <option value="">Choose a file…</option>
                      {files.map((f) => <option key={f.id} value={f.id}>{f.filename}</option>)}
                    </select>
                  </div>
                )}
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-40">
                    <span className="label">Language</span>
                    <select className="input" value={runLang} onChange={(e) => setRunLang(e.target.value as any)}>
                      <option value="auto">Auto</option>
                      {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
                    </select>
                  </div>
                  <button className="btn-primary" disabled={busy || task.trim().length < 2}><Play className="h-4 w-4" /> {busy ? 'Working…' : 'Run agent'}</button>
                </div>
              </form>
            )}
          </Card>

          {busy && (
            <Card>
              <div className="flex flex-col items-center gap-3 py-10 text-slate-400">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-glow-purple/30 border-t-glow-cyan" />
                <span className="text-sm">{active?.name} is working…</span>
              </div>
            </Card>
          )}

          {!busy && result && (
            <Card title={`${result.agent} result`} icon={<Sparkles className="h-4 w-4 text-glow-cyan" />}>
              <Markdown content={result.answer} />
              {result.actions.length > 0 && (
                <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Steps taken</p>
                  <ul className="space-y-1 text-xs text-slate-400">
                    {result.actions.map((a, i) => <li key={i}>• {a}</li>)}
                  </ul>
                </div>
              )}
              {result.sources.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Sources</p>
                  <ol className="space-y-1 text-xs">
                    {result.sources.map((s, i) => (
                      <li key={i} className="truncate">
                        <a href={s.url} target="_blank" rel="noreferrer" className="text-glow-cyan hover:underline">[{i + 1}] {s.title || s.url}</a>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
