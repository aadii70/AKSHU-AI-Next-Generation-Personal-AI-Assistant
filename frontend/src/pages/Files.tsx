import { useEffect, useRef, useState } from 'react'
import { FileText, MessageSquareText, Sparkles, Trash2, Upload } from 'lucide-react'
import { Card, EmptyState, ErrorBox, Markdown, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage, uploadFile } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

interface FileRec { id: number; filename: string; size: number; summary: string; chars: number; created_at: string }

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export default function Files() {
  const { user, refresh } = useAuth()
  const lang: Lang = user?.language || 'en'
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<FileRec[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<FileRec | null>(null)
  const [output, setOutput] = useState('')
  const [question, setQuestion] = useState('')
  const [askLang, setAskLang] = useState<'auto' | Lang>('auto')
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try { setItems(await api('/files')) } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file)
      const rec = await uploadFile<FileRec & { text_preview?: string }>('/files/upload', form)
      setItems((x) => [rec, ...x])
      setSelected(rec)
      setOutput(rec.summary || '')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  async function summarize(f: FileRec) {
    setSelected(f)
    setBusy(true)
    setError('')
    setOutput('')
    try {
      const res = await api<{ summary: string }>(`/files/${f.id}/summarize`, { method: 'POST', json: { language: 'auto' } })
      setOutput(res.summary)
      setItems((x) => x.map((i) => (i.id === f.id ? { ...i, summary: res.summary } : i)))
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault()
    if (!selected || question.trim().length < 2 || busy) return
    setBusy(true)
    setError('')
    setOutput('')
    try {
      const res = await api<{ answer: string }>(`/files/${selected.id}/ask`, { method: 'POST', json: { question: question.trim(), language: askLang } })
      setOutput(res.answer)
      setQuestion('')
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  async function remove(f: FileRec) {
    if (!window.confirm(`Delete "${f.filename}"? This cannot be undone.`)) return
    try {
      await api(`/files/${f.id}?confirm=true`, { method: 'DELETE' })
      setItems((x) => x.filter((i) => i.id !== f.id))
      if (selected?.id === f.id) { setSelected(null); setOutput('') }
      refresh()
    } catch (err) { setError(errorMessage(err)) }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(lang, 'files')}
        subtitle="Upload a document to get a summary, ask questions and get answers with sources from the file."
        icon={<FileText className="h-5 w-5" />}
        right={
          <button className="btn-primary text-xs" disabled={uploading} onClick={() => inputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" /> {uploading ? 'Uploading…' : 'Upload file'}
          </button>
        }
      />
      <input ref={inputRef} type="file" className="hidden" accept=".pdf,.docx,.txt,.csv,.xlsx,.xlsm,.md" onChange={onUpload} />

      <ErrorBox message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Card title={`Your files (${items.length})`} icon={<FileText className="h-4 w-4 text-glow-cyan" />}>
          <p className="mb-3 text-xs text-slate-500">Supported: PDF, DOCX, TXT, CSV, XLSX, MD. Max 15 MB.</p>
          {loading ? <Spinner /> : items.length === 0 ? (
            <EmptyState title="No files yet" hint="Upload a PDF, document or spreadsheet to start." icon={<Upload className="h-6 w-6" />} />
          ) : (
            <ul className="space-y-2">
              {items.map((f) => (
                <li key={f.id} className={`rounded-xl border p-3 transition ${selected?.id === f.id ? 'border-glow-cyan/40 bg-glow-cyan/5' : 'border-white/[0.06] bg-white/[0.02]'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <button className="min-w-0 text-left" onClick={() => { setSelected(f); setOutput(f.summary || ''); setError('') }}>
                      <p className="truncate text-sm font-medium text-slate-200">{f.filename}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{fmtSize(f.size)} · {f.chars.toLocaleString()} characters · {new Date(f.created_at).toLocaleDateString()}</p>
                    </button>
                    <div className="flex shrink-0 gap-1">
                      <button onClick={() => summarize(f)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-glow-cyan" title="Summarize"><Sparkles className="h-3.5 w-3.5" /></button>
                      <button onClick={() => remove(f)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={selected ? selected.filename : 'Summary and questions'} icon={<Sparkles className="h-4 w-4 text-glow-purple" />}>
          {!selected ? (
            <EmptyState title="Pick a file" hint="Select a file on the left, or upload a new one." icon={<FileText className="h-6 w-6" />} />
          ) : (
            <div className="space-y-4">
              {busy && <Spinner label="AKSHU is reading the document…" />}
              {!busy && output && (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <Markdown content={output} />
                </div>
              )}
              {!busy && !output && (
                <p className="text-xs text-slate-500">No summary yet. Click the sparkle icon to summarize this file.</p>
              )}
              <form onSubmit={ask} className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <MessageSquareText className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input className="input pl-9" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question about this file…" maxLength={1000} />
                  </div>
                  <select className="input w-auto px-2 text-xs" value={askLang} onChange={(e) => setAskLang(e.target.value as any)}>
                    <option value="auto">Auto</option>
                    {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
                  </select>
                </div>
                <button className="btn-primary text-xs" disabled={busy || question.trim().length < 2}>Ask about file</button>
              </form>
              <p className="text-[11px] text-slate-600">Deleting a file needs the “Delete files” permission in Settings.</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
