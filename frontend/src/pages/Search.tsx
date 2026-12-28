import { useState } from 'react'
import { ExternalLink, Globe, Search as SearchIcon, Sparkles, Scale, FileText } from 'lucide-react'
import { Card, ErrorBox, Markdown, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

type Mode = 'search' | 'research' | 'summarize' | 'compare'

const TABS: { id: Mode; label: string; hint: string; icon: any }[] = [
  { id: 'search', label: 'Search', hint: 'Search the web and see the sources.', icon: SearchIcon },
  { id: 'research', label: 'Research', hint: 'AI summary from top web results with citations.', icon: Sparkles },
  { id: 'summarize', label: 'Summarize URL', hint: 'Read one web page and summarize it.', icon: FileText },
  { id: 'compare', label: 'Compare', hint: 'Compare options from the web in a table.', icon: Scale },
]

export default function Search() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [mode, setMode] = useState<Mode>('search')
  const [query, setQuery] = useState('')
  const [langChoice, setLangChoice] = useState<'auto' | Lang>('auto')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [answer, setAnswer] = useState('')
  const [pageTitle, setPageTitle] = useState('')

  async function run(e: React.FormEvent) {
    e.preventDefault()
    const q = query.trim()
    if (q.length < 2 || busy) return
    setBusy(true)
    setError('')
    setAnswer('')
    setResults([])
    setPageTitle('')
    try {
      if (mode === 'search') {
        const res = await api('/search', { method: 'POST', json: { query: q } })
        setResults(res.results || [])
        if (!res.results?.length) setError('No results found. Try different words.')
      } else if (mode === 'research') {
        const res = await api('/search/research', { method: 'POST', json: { query: q, language: langChoice } })
        setAnswer(res.answer)
        setResults(res.sources || [])
      } else if (mode === 'compare') {
        const res = await api('/search/compare', { method: 'POST', json: { query: q, language: langChoice } })
        setAnswer(res.answer)
        setResults(res.sources || [])
      } else {
        const res = await api('/search/summarize', { method: 'POST', json: { url: q, language: langChoice } })
        setAnswer(res.answer)
        setPageTitle(res.title)
        setResults([{ title: res.title, url: res.url, snippet: '' }])
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const active = TABS.find((x) => x.id === mode)!

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'search')} subtitle="Search, research, summarize and compare from the open web." icon={<Globe className="h-5 w-5" />} />

      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => { setMode(id); setError(''); setAnswer(''); setResults([]); setQuery('') }} className={`btn text-xs ${mode === id ? 'bg-gradient-to-r from-glow-purple/40 to-glow-blue/30 text-white shadow-[0_0_20px_rgba(168,85,247,0.25)]' : 'btn-ghost'}`}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        <p className="mb-3 text-xs text-slate-500">{active.hint}</p>
        <form onSubmit={run} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            {mode === 'summarize' ? <ExternalLink className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /> : <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />}
            <input
              className="input pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={mode === 'summarize' ? 'https://example.com/article' : mode === 'compare' ? 'e.g. iPhone 15 vs Samsung S24' : 'What do you want to know?'}
              maxLength={2000}
            />
          </div>
          {mode !== 'search' && (
            <select className="input w-auto px-3 text-xs sm:w-36" value={langChoice} onChange={(e) => setLangChoice(e.target.value as any)}>
              <option value="auto">Auto language</option>
              {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
            </select>
          )}
          <button className="btn-primary shrink-0" disabled={busy || query.trim().length < 2}>
            {busy ? 'Working…' : mode === 'research' || mode === 'summarize' || mode === 'compare' ? 'Go' : 'Search'}
          </button>
        </form>
        <div className="mt-3"><ErrorBox message={error} /></div>
      </Card>

      {busy && (
        <Card>
          <div className="flex flex-col items-center gap-3 py-10 text-slate-400">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-glow-purple/30 border-t-glow-cyan" />
            <span className="text-sm">{mode === 'search' ? 'Searching the web…' : 'Reading sources and writing…'}</span>
          </div>
        </Card>
      )}

      {!busy && answer && (
        <Card title={pageTitle || (mode === 'compare' ? 'Comparison' : 'Research summary')} icon={<Sparkles className="h-4 w-4 text-glow-cyan" />}>
          <Markdown content={answer} />
        </Card>
      )}

      {!busy && results.length > 0 && (
        <Card title={`Sources (${results.length})`} icon={<Globe className="h-4 w-4 text-glow-purple" />}>
          <ol className="space-y-3">
            {results.map((r, i) => (
              <li key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <a href={r.url} target="_blank" rel="noreferrer" className="flex items-start gap-2 text-sm font-medium text-glow-cyan hover:underline">
                  <span className="text-slate-500">[{i + 1}]</span>
                  <span className="break-words">{r.title || r.url}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                </a>
                {r.snippet && <p className="mt-1 pl-6 text-xs leading-relaxed text-slate-400">{r.snippet}</p>}
                <p className="mt-1 break-all pl-6 text-[11px] text-slate-600">{r.url}</p>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  )
}
