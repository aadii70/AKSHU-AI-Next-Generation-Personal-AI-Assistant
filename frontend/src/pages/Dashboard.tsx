import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity, ArrowRight, Bot, Brain, Cpu, Eye, FileText, Globe, ListTodo, Mic, MicOff,
  MessageSquare, Send, Sparkles, Square, Volume2, VolumeX,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import { Card, EmptyState, ErrorBox } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'
import { speak, speechRecognitionAvailable, startListening, stopSpeaking, type Listener } from '../lib/voice'

const QUICK = [
  { to: '/chat', label: 'AI Chat', icon: MessageSquare },
  { to: '/voice', label: 'Voice', icon: Mic },
  { to: '/vision', label: 'Vision', icon: Eye },
  { to: '/search', label: 'Research', icon: Globe },
  { to: '/files', label: 'Files', icon: FileText },
  { to: '/agents', label: 'Agents', icon: Bot },
]

export default function Dashboard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const lang: Lang = user?.language || 'en'
  const [convs, setConvs] = useState<any[]>([])
  const [stats, setStats] = useState<any>(null)
  const [tasks, setTasks] = useState<any[]>([])
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [listener, setListener] = useState<Listener | null>(null)
  const [voiceOut, setVoiceOut] = useState(user?.voice_output ?? true)

  useEffect(() => {
    if (user?.voice_output !== undefined) setVoiceOut(user.voice_output)
  }, [user?.voice_output])

  useEffect(() => {
    Promise.all([api('/chat/conversations'), api('/activity/stats'), api('/productivity/tasks')])
      .then(([c, s, tk]) => {
        setConvs(c.slice(0, 5))
        setStats(s)
        setTasks(tk.filter((x: any) => x.status !== 'done').slice(0, 5))
      })
      .catch((e) => setError(errorMessage(e)))
    return () => stopSpeaking()
  }, [])

  function toggleMic() {
    if (listening) {
      listener?.stop()
      setListener(null)
      setListening(false)
      return
    }
    if (!speechRecognitionAvailable()) {
      setError('Speech recognition is not supported in this browser. Use Chrome or Edge.')
      return
    }
    setError('')
    const l = startListening(lang, {
      onResult: (text) => setInput(text),
      onError: (e) => { setError(e); setListening(false) },
      onEnd: () => { setListening(false); setListener(null) },
    })
    if (l) { setListener(l); setListening(true) }
  }

  async function toggleVoiceOut() {
    const next = !voiceOut
    setVoiceOut(next)
    try {
      await api('/settings', { method: 'PATCH', json: { voice_output: next } })
    } catch (e) { setError(errorMessage(e)) }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const text = input.trim()
    if (!text) return
    setInput('')
    nav('/chat', { state: { prompt: text } })
  }

  async function activate() {
    setSpeaking(true)
    const greeting = lang === 'hi'
      ? `नमस्ते ${user?.name || ''}! मैं AKSHU हूँ। मैं आपकी कैसे मदद कर सकती हूँ?`
      : lang === 'mr'
        ? `नमस्कार ${user?.name || ''}! मी AKSHU आहे. मी तुम्हाला कशी मदत करू शकते?`
        : `Hello ${user?.name || ''}! I am AKSHU. How can I help you today?`
    await speak(greeting, lang, user?.voice_output ?? true)
    setTimeout(() => setSpeaking(false), 2500)
  }

  return (
    <div className="space-y-6">
      {error && <ErrorBox message={error} />}

      {/* Hero */}
      <section className="glass-strong relative overflow-hidden p-6 sm:p-8 animate-fadeUp">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-glow-purple/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-glow-cyan/15 blur-3xl" />
        <div className="relative flex flex-col items-center gap-6 text-center lg:flex-row lg:text-left">
          <button onClick={toggleMic} title={t(lang, 'listen')} className="transition-transform hover:scale-[1.02] active:scale-[0.99]">
            <Avatar size="hero" state={listening ? 'listening' : speaking ? 'speaking' : 'idle'} />
          </button>
          <div className="flex-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-slate-300">
              <span className={`h-2 w-2 rounded-full ${user?.llm_configured === false ? 'bg-amber-400' : listening ? 'bg-emerald-400 animate-blink' : 'bg-glow-cyan animate-blink'}`} />
              {user?.llm_configured === false
                ? t(lang, 'statusOffline')
                : listening
                  ? t(lang, 'statusListening')
                  : t(lang, 'statusOnline')}
            </div>
            <h1 className="mt-3 text-3xl font-bold text-white sm:text-4xl">
              {t(lang, 'welcome')}, <span className="bg-gradient-to-r from-glow-purple via-glow-blue to-glow-cyan bg-clip-text text-transparent">{user?.name || 'friend'}</span>
            </h1>
            <p className="mt-2 max-w-xl text-slate-400">{t(lang, 'tagline')}</p>

            <form onSubmit={submit} className="mt-5 flex items-center gap-2">
              <div className="relative flex-1">
                <Sparkles className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-glow-cyan" />
                <input
                  className="input h-12 rounded-2xl pl-11 pr-4"
                  placeholder={listening ? t(lang, 'listening') : t(lang, 'askAnything')}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  maxLength={12000}
                />
              </div>
              <button
                type="button"
                onClick={toggleMic}
                className={`btn h-12 w-12 rounded-2xl p-0 ${listening ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40' : 'border border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'}`}
                title={t(lang, 'listen')}
              >
                {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button type="submit" className="btn-primary h-12 w-12 rounded-2xl p-0" title={t(lang, 'send')}>
                <Send className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <button onClick={activate} className="btn-ghost text-xs"><Volume2 className="h-3.5 w-3.5" /> Activate voice</button>
              <button onClick={toggleVoiceOut} className="btn-ghost text-xs">
                {voiceOut ? <Volume2 className="h-3.5 w-3.5 text-glow-cyan" /> : <VolumeX className="h-3.5 w-3.5" />}
                {voiceOut ? t(lang, 'voiceOn') : t(lang, 'voiceOff')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {QUICK.map(({ to, label, icon: Icon }) => (
          <button key={to} onClick={() => nav(to)} className="glass group flex items-center gap-3 p-4 text-left transition hover:border-glow-cyan/40 hover:bg-white/[0.07]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-glow-purple/30 to-glow-cyan/20 text-glow-cyan transition group-hover:scale-110">
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-sm font-medium text-slate-200">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent conversations */}
        <Card title={t(lang, 'recentChats')} icon={<MessageSquare className="h-4 w-4 text-glow-cyan" />} right={
          <button onClick={() => nav('/chat')} className="text-xs text-glow-cyan hover:underline">Open chat</button>
        }>
          {convs.length === 0 ? (
            <EmptyState title="No conversations yet" hint="Start a chat and it will appear here." icon={<MessageSquare className="h-6 w-6" />} />
          ) : (
            <ul className="space-y-2">
              {convs.map((c) => (
                <li key={c.id}>
                  <button onClick={() => nav('/chat', { state: { conversationId: c.id } })} className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-left text-sm text-slate-300 transition hover:bg-white/[0.07]">
                    <span className="truncate">{c.title}</span>
                    <span className="chip uppercase">{c.language}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Active tasks */}
        <Card title={t(lang, 'activeTasks')} icon={<ListTodo className="h-4 w-4 text-glow-purple" />} right={
          <button onClick={() => nav('/tasks')} className="text-xs text-glow-cyan hover:underline">Manage</button>
        }>
          {tasks.length === 0 ? (
            <EmptyState title="No active tasks" hint="Add tasks in Task Automation." icon={<ListTodo className="h-6 w-6" />} />
          ) : (
            <ul className="space-y-2">
              {tasks.map((tk) => (
                <li key={tk.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-sm">
                  <span className="truncate text-slate-300">{tk.title}</span>
                  <span className={`chip ${tk.priority === 'high' ? 'text-rose-300' : tk.priority === 'low' ? 'text-slate-400' : 'text-amber-200'}`}>{tk.priority}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Memory + status */}
        <div className="space-y-6">
          <Card title="Memory & activity" icon={<Brain className="h-4 w-4 text-glow-cyan" />}>
            <div className="grid grid-cols-2 gap-3">
              <Stat label={t(lang, 'memories')} value={stats?.memories ?? '–'} icon={<Brain className="h-4 w-4" />} />
              <Stat label="Open tasks" value={stats?.open_tasks ?? '–'} icon={<ListTodo className="h-4 w-4" />} />
              <Stat label="Activities" value={stats?.activities ?? '–'} icon={<Activity className="h-4 w-4" />} />
              <Stat label="Errors" value={stats?.errors ?? '–'} icon={<Cpu className="h-4 w-4" />} />
            </div>
            <button onClick={() => nav('/memory')} className="mt-3 flex w-full items-center justify-between rounded-xl border border-white/[0.06] px-3 py-2 text-sm text-slate-300 hover:bg-white/[0.05]">
              View memories <ArrowRight className="h-4 w-4" />
            </button>
          </Card>
          <Card title="AI status" icon={<Bot className="h-4 w-4 text-glow-purple" />}>
            <div className="space-y-2 text-sm">
              <Row k="Assistant" v="AKSHU AI" />
              <Row k="Language" v={lang.toUpperCase()} />
              <Row k="Model server" v={user?.llm_configured === false ? 'Not configured' : 'Connected'} good={user?.llm_configured !== false} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, icon }: { label: string; value: any; icon: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
      <div className="flex items-center gap-1.5 text-xs text-slate-400">{icon}{label}</div>
      <div className="mt-1 text-2xl font-bold text-white">{value}</div>
    </div>
  )
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-slate-400">{k}</span>
      <span className={good === false ? 'text-amber-300' : 'text-slate-200'}>{v}</span>
    </div>
  )
}
