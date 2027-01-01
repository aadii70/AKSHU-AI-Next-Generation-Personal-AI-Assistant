import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity, Brain, Cpu, Eye, FileText, Globe, Leaf, ListTodo, Mic, MessageSquare,
  Paperclip, Send, Square, Sun, Volume2, VolumeX, Image as ImageIcon,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import { EmptyState, ErrorBox } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'
import { speak, speechRecognitionAvailable, startListening, stopSpeaking, type Listener } from '../lib/voice'

const QUICK = [
  { to: '/chat', key: 'chat', icon: MessageSquare, color: 'from-emerald-400/30 to-emerald-500/5 text-emerald-300' },
  { to: '/voice', key: 'voice', icon: Mic, color: 'from-amber-400/30 to-amber-500/5 text-amber-300' },
  { to: '/vision', key: 'vision', icon: Eye, color: 'from-sky-400/30 to-sky-500/5 text-sky-300' },
  { to: '/search', key: 'search', icon: Globe, color: 'from-cyan-400/30 to-cyan-500/5 text-cyan-300' },
  { to: '/tasks', key: 'tasks', icon: ListTodo, color: 'from-blue-400/30 to-blue-500/5 text-blue-300' },
  { to: '/computer', key: 'computer', icon: Cpu, color: 'from-violet-400/30 to-violet-500/5 text-violet-300' },
]

const CONV_ICONS = [Leaf, FileText, Sun, Globe, MessageSquare]
const COMPACT_KEY = 'akshu.dashboard.compact'
const FIT_HEIGHT = '[@media(min-width:1024px)_and_(min-height:900px)]:h-[calc(100vh-116px)] [@media(min-width:1024px)_and_(min-height:900px)]:overflow-hidden'

export default function Dashboard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const lang: Lang = user?.language || 'en'
  const [convs, setConvs] = useState<any[]>([])
  const [stats, setStats] = useState<any>(null)
  const [allTasks, setAllTasks] = useState<any[]>([])
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [listener, setListener] = useState<Listener | null>(null)
  const [voiceOut, setVoiceOut] = useState(user?.voice_output ?? true)
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem(COMPACT_KEY) === '1' } catch { return false }
  })

  useEffect(() => {
    try { localStorage.setItem(COMPACT_KEY, compact ? '1' : '0') } catch { /* ignore */ }
  }, [compact])

  useEffect(() => {
    if (user?.voice_output !== undefined) setVoiceOut(user.voice_output)
  }, [user?.voice_output])

  useEffect(() => {
    Promise.all([api('/chat/conversations'), api('/activity/stats'), api('/productivity/tasks')])
      .then(([c, s, tk]) => {
        setConvs(c.slice(0, 4))
        setStats(s)
        setAllTasks(tk)
      })
      .catch((e) => setError(errorMessage(e)))
    return () => stopSpeaking()
  }, [])

  const activeTasks = allTasks.filter((x: any) => x.status !== 'done').slice(0, 4)
  const doneCount = allTasks.filter((x: any) => x.status === 'done').length
  const totalTasks = allTasks.length
  const tasksPct = totalTasks ? (doneCount / totalTasks) * 100 : 0
  const aiPct = user?.llm_configured === false ? 35 : 100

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

  /* Panels */
  const recentPanel = (
    <section className={`panel animate-fadeUp dash-recent ${compact ? 'p-3' : 'p-5'}`}>
      <div className={`flex items-center justify-between gap-2 dash-panel-head ${compact ? 'mb-2' : 'mb-4'}`}>
        <h2 className="panel-title">{t(lang, 'recentChats')}</h2>
        <button onClick={() => nav('/chat')} className="inline-flex items-center gap-1 text-xs text-glow-cyan hover:underline">
          {t(lang, 'seeAll')} <span aria-hidden>→</span>
        </button>
      </div>
      {convs.length === 0 ? (
        <EmptyState compact={compact} title="No conversations yet" hint="Start a chat and it will appear here." icon={<MessageSquare className="h-6 w-6" />} />
      ) : (
        <ul className={`dash-conv-list ${compact ? 'space-y-1.5' : 'space-y-2'}`}>
          {convs.map((c, i) => {
            const Icon = CONV_ICONS[i % CONV_ICONS.length]
            return (
              <li key={c.id}>
                <button onClick={() => nav('/chat', { state: { conversationId: c.id } })} className={`flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 text-left transition hover:border-glow-cyan/30 hover:bg-white/[0.06] ${compact ? 'py-2' : 'py-2.5'}`}>
                  <span className={`dash-conv-icon flex shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300 ${compact ? 'h-7 w-7' : 'h-8 w-8'}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-200">{c.title}</span>
                  <span className="chip uppercase">{c.language}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )

  const overviewPanel = (
    <section className={`panel animate-fadeUp dash-overview ${compact ? 'p-3' : 'p-5'}`}>
      <div className={`flex items-center justify-between gap-2 dash-panel-head ${compact ? 'mb-2' : 'mb-4'}`}>
        <h2 className="panel-title">{t(lang, 'systemOverview')}</h2>
        <Activity className="h-4 w-4 text-glow-cyan" />
      </div>
      <div className={`dash-gauges grid grid-cols-4 ${compact ? 'gap-1.5' : 'gap-2'}`}>
        <Gauge compact={compact} label={t(lang, 'gaugeTasks')} pct={tasksPct} value={`${Math.round(tasksPct)}%`} />
        <Gauge compact={compact} label={t(lang, 'gaugeMemories')} pct={Math.min(100, (stats?.memories ?? 0) * 10)} value={String(stats?.memories ?? '–')} />
        <Gauge compact={compact} label={t(lang, 'gaugeActivity')} pct={Math.min(100, (stats?.activities ?? 0) * 5)} value={String(stats?.activities ?? '–')} />
        <Gauge compact={compact} label={t(lang, 'gaugeAI')} pct={aiPct} value={`${aiPct}%`} />
      </div>
    </section>
  )

  const quickPanel = (
    <section className={`panel animate-fadeUp dash-quick ${compact ? 'p-3' : 'p-5'}`}>
      <div className={`flex items-center justify-between gap-2 dash-panel-head ${compact ? 'mb-2' : 'mb-4'}`}>
        <h2 className="panel-title">{t(lang, 'quickActions')}</h2>
        <button onClick={() => nav('/missions')} className="inline-flex items-center gap-1 text-xs text-glow-cyan hover:underline">
          {t(lang, 'seeAll')} <span aria-hidden>→</span>
        </button>
      </div>
      <div className={`dash-quick-grid grid grid-cols-3 ${compact ? 'gap-2' : 'gap-2.5'}`}>
        {QUICK.map(({ to, key, icon: Icon, color }) => (
          <button
            key={to}
            onClick={() => nav(to)}
            className={`dash-quick-btn group flex flex-col items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 text-center transition hover:border-glow-cyan/40 hover:bg-white/[0.07] ${compact ? 'py-2' : 'py-3'}`}
          >
            <span className={`dash-quick-icon flex items-center justify-center rounded-full bg-gradient-to-br transition group-hover:scale-110 ${compact ? 'h-8 w-8' : 'h-10 w-10'} ${color}`}>
              <Icon className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
            </span>
            <span className="dash-quick-label text-xs font-medium text-slate-200">{t(lang, key)}</span>
          </button>
        ))}
      </div>
    </section>
  )

  const tasksPanel = (
    <section className={`panel animate-fadeUp dash-tasks ${compact ? 'p-3' : 'p-5'}`}>
      <div className={`flex items-center justify-between gap-2 dash-panel-head ${compact ? 'mb-2' : 'mb-4'}`}>
        <h2 className="panel-title">{t(lang, 'activeTasks')}</h2>
        <button onClick={() => nav('/tasks')} className="inline-flex items-center gap-1 text-xs text-glow-cyan hover:underline">
          {t(lang, 'seeAll')} <span aria-hidden>→</span>
        </button>
      </div>
      {activeTasks.length === 0 ? (
        <EmptyState compact={compact} title="No active tasks" hint="Add tasks in Task Automation." icon={<ListTodo className="h-6 w-6" />} />
      ) : (
        <ul className={`dash-task-list ${compact ? 'space-y-1.5' : 'space-y-2'}`}>
          {activeTasks.map((tk) => (
            <li key={tk.id} className={`flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 ${compact ? 'py-2' : 'py-2.5'}`}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-glow-cyan/50 text-[10px] text-glow-cyan">
                <Brain className="h-3 w-3" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-slate-200">{tk.title}</div>
                {tk.due_at && <div className="text-[11px] text-rose-300">Due {new Date(tk.due_at).toLocaleString()}</div>}
              </div>
              <span className={`chip ${tk.priority === 'high' ? 'text-rose-300' : tk.priority === 'low' ? 'text-slate-400' : 'text-amber-200'}`}>{tk.priority}</span>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => nav('/memory')} className={`dash-mem-btn flex w-full items-center justify-between rounded-xl border border-white/[0.06] px-3 text-sm text-slate-300 transition hover:bg-white/[0.05] ${compact ? 'mt-2 py-1.5' : 'mt-3 py-2'}`}>
        {t(lang, 'viewMemories')} <span aria-hidden>→</span>
      </button>
    </section>
  )

  return (
    <div className={compact ? `dash-root dash-compact -mt-2 flex flex-col gap-3 lg:gap-4 ${FIT_HEIGHT}` : '-mt-2 space-y-5'}>
      {error && <ErrorBox message={error} />}

      {/* Center stage: fills the whole screen, or shrinks in compact mode */}
      <section className={`dash-hero glass-strong relative flex shrink-0 items-center justify-center overflow-hidden animate-fadeUp ${compact ? 'p-3 sm:p-4' : 'min-h-[calc(100vh-116px)] p-5 sm:p-8'}`}>
        {/* Glow + ring decorations */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[760px] w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-glow-blue/10 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-glow-purple/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-glow-cyan/10 blur-3xl" />

        <div className={`dash-hero-inner relative flex w-full max-w-6xl flex-col items-center ${compact ? 'gap-3 lg:gap-4' : 'gap-6 lg:gap-8'}`}>
          <div className={`dash-row flex w-full flex-col items-center lg:flex-row lg:justify-between ${compact ? 'gap-3 lg:gap-6' : 'gap-6 lg:gap-10'}`}>
            {/* Greeting bubble */}
            <div className={`dash-bubble relative w-full max-w-md shrink-0 rounded-3xl rounded-br-md border border-glow-cyan/40 bg-navy-900/85 shadow-[0_0_40px_rgba(34,211,238,0.25)] ${compact ? 'p-4 sm:max-w-sm lg:mt-2 lg:p-5' : 'p-6 lg:mt-6 lg:p-7'}`}>
              <div className={`dash-greeting font-bold leading-tight text-white ${compact ? 'text-2xl lg:text-3xl' : 'text-3xl lg:text-4xl'}`}>
                {t(lang, 'welcome')}, <span className="text-glow-cyan">{user?.name || 'friend'}!</span>
              </div>
              <p className={`dash-sub text-slate-300 ${compact ? 'mt-1.5 text-sm lg:text-base' : 'mt-2 text-base lg:text-lg'}`}>{t(lang, 'howCanIHelp')}</p>
              <svg viewBox="0 0 140 18" className={`dash-squiggle text-glow-cyan ${compact ? 'mt-2 h-4 w-32' : 'mt-3 h-5 w-44 lg:w-56'}`} fill="none">
                <path
                  d="M0 9 L12 9 L16 3 L20 15 L24 5 L28 12 L32 9 L48 9 L52 2 L56 16 L60 9 L74 9 L78 4 L82 14 L86 7 L90 10 L94 9 L140 9"
                  stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* Avatar */}
            <div className="flex flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                <div className="pointer-events-none absolute -inset-[17%] rounded-full border border-glow-cyan/15" />
                <div className="pointer-events-none absolute -inset-[9%] rounded-full border border-dashed border-glow-cyan/15" />
                <button onClick={toggleMic} title={t(lang, 'listen')} className="relative transition-transform hover:scale-[1.02] active:scale-[0.99]">
                  <Avatar size={compact ? 'compact' : 'stage'} state={listening ? 'listening' : speaking ? 'speaking' : 'idle'} />
                </button>
              </div>
              <div className={`dash-status inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] text-slate-300 ${compact ? 'mt-2 px-3 py-1 text-xs' : 'mt-5 px-4 py-1.5 text-sm'}`}>
                <span className={`h-2 w-2 rounded-full ${user?.llm_configured === false ? 'bg-amber-400' : listening ? 'bg-emerald-400 animate-blink' : 'bg-glow-cyan animate-blink'}`} />
                {user?.llm_configured === false
                  ? t(lang, 'statusOffline')
                  : listening
                    ? t(lang, 'statusListening')
                    : t(lang, 'statusOnline')}
              </div>
            </div>
          </div>

          {/* Input bar */}
          <form onSubmit={submit} className="relative w-full max-w-4xl">
            <div className={`dash-input flex items-center gap-2 rounded-full border border-glow-cyan/30 bg-navy-950/80 shadow-[0_0_30px_rgba(34,211,238,0.15)] transition focus-within:border-glow-cyan/70 focus-within:shadow-[0_0_36px_rgba(34,211,238,0.3)] ${compact ? 'py-1.5 pl-4 pr-2' : 'py-2.5 pl-5 pr-2.5'}`}>
              <button
                type="button"
                onClick={toggleMic}
                title={t(lang, 'listen')}
                className={`flex shrink-0 items-center justify-center rounded-full transition ${compact ? 'h-9 w-9' : 'h-10 w-10'} ${listening ? 'bg-emerald-500/25 text-emerald-300' : 'text-glow-cyan hover:bg-white/10'}`}
              >
                {listening ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
              </button>
              <input
                className={`min-w-0 flex-1 bg-transparent text-slate-100 placeholder-slate-500 outline-none ${compact ? 'h-10 text-sm' : 'h-12 text-base'}`}
                placeholder={listening ? t(lang, 'listening') : t(lang, 'askAnything')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={12000}
              />
              <button type="button" onClick={() => nav('/files')} title={t(lang, 'files')} className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white sm:flex">
                <Paperclip className="h-5 w-5" />
              </button>
              <button type="button" onClick={() => nav('/vision')} title={t(lang, 'vision')} className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white sm:flex">
                <ImageIcon className="h-5 w-5" />
              </button>
              <button type="submit" title={t(lang, 'send')} className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-glow-cyan to-glow-blue text-white shadow-[0_0_20px_rgba(34,211,238,0.5)] transition hover:brightness-110 ${compact ? 'h-10 w-10' : 'h-12 w-12'}`}>
                <Send className="h-5 w-5" />
              </button>
            </div>
          </form>

          <div className={`dash-actions relative flex flex-wrap items-center justify-center ${compact ? 'gap-2' : 'gap-3'}`}>
            <button onClick={activate} className={`btn-ghost ${compact ? 'text-xs' : 'text-sm'}`}><Volume2 className="h-4 w-4" /> Activate voice</button>
            <button onClick={toggleVoiceOut} className={`btn-ghost ${compact ? 'text-xs' : 'text-sm'}`}>
              {voiceOut ? <Volume2 className="h-4 w-4 text-glow-cyan" /> : <VolumeX className="h-4 w-4" />}
              {voiceOut ? t(lang, 'voiceOn') : t(lang, 'voiceOff')}
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={compact}
              onClick={() => setCompact((v) => !v)}
              title={t(lang, 'compactMode')}
              className={`btn-ghost ${compact ? 'text-xs' : 'text-sm'}`}
            >
              <span className={`relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition ${compact ? 'bg-glow-cyan/70' : 'bg-white/15'}`}>
                <span className={`absolute h-3 w-3 rounded-full bg-white transition-all ${compact ? 'left-[18px]' : 'left-0.5'}`} />
              </span>
              {t(lang, 'compactMode')}
            </button>
          </div>
        </div>
      </section>

      {compact ? (
        <div className="dash-grid grid min-h-0 flex-1 gap-3 lg:gap-4">
          {recentPanel}
          {overviewPanel}
          {quickPanel}
          {tasksPanel}
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          {/* Left column */}
          <div className="flex min-h-0 flex-col gap-5">
            {recentPanel}
          </div>

          {/* Right column */}
          <div className="flex min-h-0 flex-col gap-5">
            {overviewPanel}
            {quickPanel}
            {tasksPanel}
          </div>
        </div>
      )}
    </div>
  )
}

function Gauge({ label, pct, value, compact = false }: { label: string; pct: number; value: string; compact?: boolean }) {
  const p = Math.max(0, Math.min(100, Math.round(pct || 0)))
  return (
    <div className={`flex flex-col items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
      <div
        className={`dash-gauge-ring relative flex items-center justify-center rounded-full ${compact ? 'h-12 w-12' : 'h-16 w-16'}`}
        style={{
          background: `conic-gradient(#22d3ee ${p * 3.6}deg, rgba(255,255,255,0.08) 0deg)`,
          boxShadow: '0 0 18px rgba(34,211,238,0.25)',
        }}
      >
        <div className={`dash-gauge-inner flex items-center justify-center rounded-full bg-navy-900 font-bold text-white ${compact ? 'h-[38px] w-[38px] text-xs' : 'h-[52px] w-[52px] text-sm'}`}>
          {value}
        </div>
      </div>
      <span className="dash-gauge-label text-center text-[11px] leading-tight text-slate-400">{label}</span>
    </div>
  )
}
