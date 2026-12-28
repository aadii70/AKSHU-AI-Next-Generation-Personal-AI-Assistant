import { useEffect, useState } from 'react'
import { Globe, Keyboard, Link2, AppWindow, Camera, Cpu, ShieldCheck, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

export default function Computer() {
  const { user, refresh } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [caps, setCaps] = useState<any>(null)
  const [log, setLog] = useState<any[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [app, setApp] = useState('notepad')
  const [url, setUrl] = useState('https://')
  const [text, setText] = useState('')
  const [fetchUrl, setFetchUrl] = useState('https://')
  const [pageText, setPageText] = useState<any>(null)
  const [shot, setShot] = useState<any>(null)

  async function load() {
    try {
      const [c, l] = await Promise.all([api('/automation/capabilities'), api('/activity?module=computer&limit=15')])
      setCaps(c)
      setLog(l)
    } catch (e) { setError(errorMessage(e)) }
  }
  useEffect(() => { load() }, [])

  async function run(kind: string, path: string, body: any, after?: (res: any) => void) {
    setBusy(kind)
    setError('')
    setMessage('')
    try {
      const res = await api(path, { method: 'POST', json: body })
      if (after) after(res)
      else setMessage(res.message || 'Done.')
      load()
    } catch (e) { setError(errorMessage(e)) } finally { setBusy('') }
  }

  async function enablePerm(key: string) {
    if (!user) return
    try {
      const perms = { ...(user.permissions || { computer: false, browser: false, email_send: false, file_delete: false }), [key]: true }
      await api('/settings', { method: 'PATCH', json: { permissions: perms } })
      await refresh()
      load()
    } catch (e) { setError(errorMessage(e)) }
  }

  const perms = caps?.permissions || user?.permissions || {}
  const permControl = perms.computer ? (
    <span className="chip border-emerald-400/30 text-emerald-300"><ShieldCheck className="h-3 w-3" /> Computer control allowed</span>
  ) : (
    <button onClick={() => enablePerm('computer')} className="btn-ghost text-xs"><ShieldCheck className="h-3.5 w-3.5" /> Allow computer control</button>
  )
  const permBrowser = perms.browser ? (
    <span className="chip border-emerald-400/30 text-emerald-300"><ShieldCheck className="h-3 w-3" /> Browser allowed</span>
  ) : (
    <button onClick={() => enablePerm('browser')} className="btn-ghost text-xs"><ShieldCheck className="h-3.5 w-3.5" /> Allow browser</button>
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(lang, 'computer')}
        subtitle="AKSHU works only on this device. Each action runs here directly and is logged."
        icon={<Cpu className="h-5 w-5" />}
        right={<button onClick={load} className="btn-ghost text-xs"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>}
      />

      <div className="glass flex flex-wrap items-center gap-3 p-4 text-xs text-slate-400">
        <span className="text-slate-300">OS: <b className="text-white">{caps?.os || '…'}</b></span>
        {permControl}
        {permBrowser}
        <Link to="/settings" className="text-glow-cyan hover:underline">Manage permissions</Link>
      </div>

      {error && <ErrorBox message={error} />}
      {message && <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Open an application" icon={<AppWindow className="h-4 w-4 text-glow-cyan" />}>
          <div className="flex gap-2">
            <select className="input" value={app} onChange={(e) => setApp(e.target.value)}>
              {(caps?.apps || []).map((a: string) => <option key={a} value={a}>{a}</option>)}
            </select>
            <button className="btn-primary shrink-0" disabled={busy === 'app'} onClick={() => run('app', '/automation/open-app', { app })}>
              Open
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Only apps on the safe list can be opened.</p>
        </Card>

        <Card title="Open a website" icon={<Globe className="h-4 w-4 text-glow-cyan" />}>
          <div className="flex gap-2">
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" />
            <button className="btn-primary shrink-0" disabled={busy === 'url'} onClick={() => run('url', '/automation/open-url', { url })}>
              <Link2 className="h-4 w-4" /> Open
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Opens in the default browser of this computer.</p>
        </Card>

        <Card title="Type text in the active window" icon={<Keyboard className="h-4 w-4 text-glow-cyan" />}>
          <textarea className="input min-h-[80px]" placeholder="Text that AKSHU should type…" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              {caps && !caps.typing_available ? 'Typing needs the optional pyautogui package on the server.' : 'Focus the target window within 1 second.'}
            </span>
            <button className="btn-primary shrink-0" disabled={!text.trim() || busy === 'type'} onClick={() => run('type', '/automation/type', { text })}>
              Type
            </button>
          </div>
        </Card>

        <Card title="Look at this screen" icon={<Camera className="h-4 w-4 text-glow-cyan" />}>
          <button className="btn-primary" disabled={busy === 'shot'} onClick={() => run('shot', '/automation/screenshot', {}, setShot)}>
            <Camera className="h-4 w-4" /> {busy === 'shot' ? 'Taking screenshot…' : 'Take a screenshot'}
          </button>
          <p className="mt-2 text-xs text-slate-500">
            {caps && !caps.screenshot_available ? 'Screenshots need the pyautogui package on the server.' : 'Captures the current screen of this device.'}
          </p>
          {shot?.image && (
            <div className="mt-3">
              <img src={shot.image} alt="Device screenshot" className="w-full rounded-xl border border-white/10" />
              <p className="mt-1 text-xs text-slate-500">{shot.width}×{shot.height}</p>
            </div>
          )}
        </Card>

        <Card title="Read a web page" icon={<Globe className="h-4 w-4 text-glow-cyan" />}>
          <div className="flex gap-2">
            <input className="input" value={fetchUrl} onChange={(e) => setFetchUrl(e.target.value)} placeholder="https://example.com/article" />
            <button className="btn-primary shrink-0" disabled={busy === 'fetch' || !perms.browser} onClick={() => run('fetch', '/automation/browser/fetch', { url: fetchUrl }, setPageText)}>
              Read
            </button>
          </div>
          {pageText && (
            <div className="mt-3 max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-slate-300">
              <div className="mb-1 font-semibold text-white">{pageText.title} <span className="chip ml-1">{pageText.engine}</span></div>
              <p className="whitespace-pre-wrap">{pageText.text.slice(0, 1500)}{pageText.text.length > 1500 ? '…' : ''}</p>
            </div>
          )}
        </Card>
      </div>

      <Card title="Computer activity log" icon={<Cpu className="h-4 w-4 text-glow-purple" />}>
        {!caps ? <Spinner /> : log.length === 0 ? (
          <EmptyState title="No computer actions yet" />
        ) : (
          <ul className="space-y-2">
            {log.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="text-slate-200">{a.action}</span>
                  {a.detail && <span className="ml-2 truncate text-xs text-slate-500">{a.detail}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs">
                  <span className={a.status === 'error' ? 'text-rose-300' : 'text-emerald-300'}>{a.status}</span>
                  <span className="text-slate-500">{new Date(a.created_at).toLocaleString()}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
