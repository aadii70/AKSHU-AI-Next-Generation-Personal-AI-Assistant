import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity, Brain, Check, Cpu, HardDrive, MemoryStick, Play, Rocket, ShieldAlert, Square, Trash2, X,
} from 'lucide-react'
import { Card, EmptyState, ErrorBox, Markdown, Notice, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { t, type Lang } from '../lib/i18n'

interface Step {
  id: string
  title: string
  agent: string
  tool: string
  input: unknown
  status: 'pending' | 'running' | 'awaiting_approval' | 'approved' | 'skipped' | 'done' | 'failed'
  result: string
}

interface Mission {
  id: number
  goal: string
  language: string
  status: 'planning' | 'running' | 'awaiting_approval' | 'completed' | 'partial' | 'failed' | 'cancelled'
  plan: Step[]
  result: string
  error: string
  created_at: string
  updated_at: string
}

interface Stats {
  version: string
  cpu_percent: number
  memory: { percent: number; used_mb: number; total_mb: number }
  disk: { percent: number; used_gb: number; total_gb: number }
  process_memory_mb: number
  providers: { primary: boolean; gemini: boolean; anthropic: boolean; models: Record<string, string> }
  counts: { missions: number; missions_active: number; memories: number; tasks_open: number; files: number }
}

const AGENT_LABELS: Record<string, string> = {
  research: 'Research', coding: 'Coding', developer: 'Developer', browser: 'Browser',
  data: 'Data Analyst', secretary: 'Personal Secretary', file: 'File Manager',
  security: 'Security', automation: 'Task Automation', assistant: 'Assistant',
}

const TOOL_LABELS: Record<string, string> = {
  none: 'Reasoning', web_search: 'Web search', read_url: 'Read web page', read_document: 'Read document',
  open_app: 'Open app', open_url: 'Open website', remember: 'Save memory', create_task: 'Create task',
  create_reminder: 'Create reminder', save_report: 'Save report', terminal: 'Shell command',
}

const ACTIVE = ['planning', 'running', 'awaiting_approval']

const STATUS_STYLE: Record<string, string> = {
  planning: 'border-sky-400/40 bg-sky-500/10 text-sky-300',
  queued: 'border-sky-400/40 bg-sky-500/10 text-sky-300',
  running: 'border-glow-cyan/40 bg-cyan-500/10 text-cyan-300',
  awaiting_approval: 'border-amber-400/40 bg-amber-500/10 text-amber-300',
  approved: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300',
  pending: 'border-white/10 bg-white/[0.04] text-slate-400',
  done: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300',
  completed: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300',
  partial: 'border-amber-400/40 bg-amber-500/10 text-amber-300',
  failed: 'border-rose-400/40 bg-rose-500/10 text-rose-300',
  skipped: 'border-white/10 bg-white/[0.04] text-slate-400',
  cancelled: 'border-white/10 bg-white/[0.04] text-slate-400',
}

export default function Missions() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [missions, setMissions] = useState<Mission[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selected, setSelected] = useState<Mission | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [goal, setGoal] = useState('')
  const [langChoice, setLangChoice] = useState<'auto' | Lang>('auto')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const selectedRef = useRef<number | null>(null)
  selectedRef.current = selectedId

  const loadList = useCallback(async () => {
    try {
      const rows = await api<Mission[]>('/missions')
      setMissions(rows)
      if (selectedRef.current === null && rows.length > 0) {
        setSelectedId(rows[0].id)
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadStats = useCallback(async () => {
    try {
      setStats(await api<Stats>('/system/stats'))
    } catch {
      // Stats are optional; keep the page usable.
    }
  }, [])

  const loadSelected = useCallback(async (id: number) => {
    try {
      const m = await api<Mission>(`/missions/${id}`)
      setSelected(m)
      setMissions((prev) => prev.map((x) => (x.id === id ? m : x)))
    } catch {
      // Mission may have been deleted.
    }
  }, [])

  useEffect(() => {
    void loadList()
    void loadStats()
  }, [loadList, loadStats])

  // Poll the list so new and updated missions appear.
  useEffect(() => {
    const timer = setInterval(() => {
      void loadList()
      void loadStats()
    }, 3000)
    return () => clearInterval(timer)
  }, [loadList, loadStats])

  // Poll the open mission faster while it is active.
  useEffect(() => {
    if (selectedId === null) { setSelected(null); return }
    void loadSelected(selectedId)
    const timer = setInterval(() => {
      if (selectedRef.current !== null) void loadSelected(selectedRef.current)
    }, 1500)
    return () => clearInterval(timer)
  }, [selectedId, loadSelected])

  async function startMission(e: React.FormEvent) {
    e.preventDefault()
    if (goal.trim().length < 5 || busy) return
    setBusy(true); setError('')
    try {
      const m = await api<Mission>('/missions', { method: 'POST', json: { goal: goal.trim(), language: langChoice } })
      setGoal('')
      setMissions((prev) => [m, ...prev])
      setSelectedId(m.id)
      setSelected(m)
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  async function approve(missionId: number, stepId: string, ok: boolean) {
    setError('')
    try {
      const m = await api<Mission>(`/missions/${missionId}/approve`, { method: 'POST', json: { step_id: stepId, approved: ok } })
      setSelected(m)
      setMissions((prev) => prev.map((x) => (x.id === m.id ? m : x)))
    } catch (e) { setError(errorMessage(e)) }
  }

  async function cancelMission(missionId: number) {
    setError('')
    try {
      const m = await api<Mission>(`/missions/${missionId}/cancel`, { method: 'POST' })
      setSelected(m)
      setMissions((prev) => prev.map((x) => (x.id === m.id ? m : x)))
    } catch (e) { setError(errorMessage(e)) }
  }

  async function removeMission(missionId: number) {
    setError('')
    try {
      await api(`/missions/${missionId}`, { method: 'DELETE' })
      setMissions((prev) => prev.filter((x) => x.id !== missionId))
      if (selectedRef.current === missionId) {
        setSelectedId(null)
        setSelected(null)
      }
    } catch (e) { setError(errorMessage(e)) }
  }

  const activeSelected = selected && ACTIVE.includes(selected.status)

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(lang, 'missions')}
        subtitle="Give one goal. AKSHU plans the steps, runs real tools, asks approval for sensitive actions and verifies the result."
        icon={<Rocket className="h-5 w-5" />}
      />
      <ErrorBox message={error} />
      {user && !user.llm_configured && <Notice>No AI key is set on the server. Missions need an LLM key in backend/.env to run.</Notice>}

      <Card title="New mission" icon={<Play className="h-4 w-4 text-glow-cyan" />}>
        <form onSubmit={startMission} className="space-y-3">
          <textarea
            className="input min-h-[84px]"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={3000}
            placeholder="e.g. Research the top 3 solar companies in India and save a short report."
            required
          />
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <span className="label">Language</span>
              <select className="input" value={langChoice} onChange={(e) => setLangChoice(e.target.value as any)}>
                <option value="auto">Auto</option>
                <option value="en">English</option>
                <option value="hi">हिंदी</option>
                <option value="mr">मराठी</option>
              </select>
            </div>
            <button className="btn-primary" disabled={busy || goal.trim().length < 5}>
              <Rocket className="h-4 w-4" /> {busy ? 'Starting…' : 'Start mission'}
            </button>
          </div>
        </form>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
        <div className="space-y-4">
          <Card title="Missions" icon={<Activity className="h-4 w-4 text-glow-cyan" />}>
            {loading ? <Spinner /> : missions.length === 0 ? (
              <EmptyState title="No missions yet" hint="Start your first mission above. AKSHU will plan and run it step by step." icon={<Rocket className="h-6 w-6" />} />
            ) : (
              <div className="space-y-2">
                {missions.map((m) => (
                  <div
                    key={m.id}
                    className={`group flex items-start gap-2 rounded-xl border p-3 transition ${selectedId === m.id ? 'border-glow-cyan/40 bg-white/[0.04]' : 'border-white/[0.06] bg-white/[0.02] hover:border-white/15'}`}
                  >
                    <button onClick={() => setSelectedId(m.id)} className="min-w-0 flex-1 text-left">
                      <p className="line-clamp-2 text-sm text-white">{m.goal}</p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${STATUS_STYLE[m.status] || STATUS_STYLE.pending}`}>{m.status.replace('_', ' ')}</span>
                        <span className="text-[10px] text-slate-500">{m.plan.length} steps</span>
                      </div>
                    </button>
                    <button onClick={() => removeMission(m.id)} title="Delete mission" className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-white/10 hover:text-rose-300 group-hover:opacity-100">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {stats && (
            <Card title="System performance" icon={<Cpu className="h-4 w-4 text-glow-cyan" />} right={<span className="chip">v{stats.version}</span>}>
              <div className="grid grid-cols-2 gap-3">
                <StatBar label="CPU" value={stats.cpu_percent} icon={<Cpu className="h-3.5 w-3.5" />} />
                <StatBar label="RAM" value={stats.memory.percent} detail={`${(stats.memory.used_mb / 1024).toFixed(1)} / ${(stats.memory.total_mb / 1024).toFixed(1)} GB`} icon={<MemoryStick className="h-3.5 w-3.5" />} />
                <StatBar label="Disk" value={stats.disk.percent} detail={`${stats.disk.used_gb} / ${stats.disk.total_gb} GB`} icon={<HardDrive className="h-3.5 w-3.5" />} />
                <StatBar label="App memory" value={Math.min(100, stats.process_memory_mb / 10)} detail={`${stats.process_memory_mb} MB`} icon={<Brain className="h-3.5 w-3.5" />} />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <MiniCount label="Active missions" value={stats.counts.missions_active} />
                <MiniCount label="Memories" value={stats.counts.memories} />
                <MiniCount label="Open tasks" value={stats.counts.tasks_open} />
                <MiniCount label="Files" value={stats.counts.files} />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="chip">chat: {stats.providers.models.chat}</span>
                {stats.providers.models.reasoning && stats.providers.models.reasoning !== stats.providers.models.chat && (
                  <span className="chip">reasoning: {stats.providers.models.reasoning}</span>
                )}
                <span className="chip">providers: {[stats.providers.primary && 'primary', stats.providers.gemini && 'gemini', stats.providers.anthropic && 'anthropic'].filter(Boolean).join(', ') || 'none'}</span>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {!selected ? (
            <Card>
              <EmptyState title="Choose a mission" hint="Its step timeline and result will show here." icon={<Rocket className="h-6 w-6" />} />
            </Card>
          ) : (
            <>
              <Card
                title={`Mission #${selected.id}`}
                icon={<Activity className="h-4 w-4 text-glow-cyan" />}
                right={
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLE[selected.status] || STATUS_STYLE.pending}`}>{selected.status.replace('_', ' ')}</span>
                    {activeSelected && (
                      <button onClick={() => cancelMission(selected.id)} className="btn-ghost px-2 py-1 text-xs" title="Cancel mission">
                        <Square className="h-3 w-3" /> Cancel
                      </button>
                    )}
                  </div>
                }
              >
                <p className="text-sm text-white">{selected.goal}</p>
                {activeSelected && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
                    <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-glow-purple/30 border-t-glow-cyan" />
                    {selected.status === 'awaiting_approval' ? 'Waiting for your approval…' : selected.status === 'planning' ? 'Planning steps…' : 'Running steps…'}
                  </div>
                )}

                <div className="mt-4 space-y-2">
                  {selected.plan.length === 0 && selected.status === 'planning' && <Spinner label="The planner is making a plan…" />}
                  {selected.plan.map((s) => (
                    <div key={s.id} className={`rounded-xl border p-3 ${STATUS_STYLE[s.status] || STATUS_STYLE.pending}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">{s.id}</span>
                            <span className="text-sm font-medium text-white">{s.title}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                            <span className="chip">{AGENT_LABELS[s.agent] || s.agent}</span>
                            <span className="chip">{TOOL_LABELS[s.tool] || s.tool}</span>
                            <span className="chip capitalize">{s.status.replace('_', ' ')}</span>
                          </div>
                        </div>
                        {s.status === 'running' && <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-glow-cyan" />}
                      </div>

                      {s.tool !== 'none' && typeof s.input === 'string' && s.input && (
                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-black/30 p-2 text-[11px] text-slate-400">{s.input.slice(0, 300)}</pre>
                      )}

                      {s.status === 'awaiting_approval' && (
                        <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3">
                          <p className="flex items-center gap-1.5 text-xs text-amber-200">
                            <ShieldAlert className="h-3.5 w-3.5" /> This sensitive step needs your approval before it runs.
                          </p>
                          <div className="mt-2 flex gap-2">
                            <button onClick={() => approve(selected.id, s.id, true)} className="btn-primary px-3 py-1.5 text-xs">
                              <Check className="h-3.5 w-3.5" /> Approve
                            </button>
                            <button onClick={() => approve(selected.id, s.id, false)} className="btn-ghost px-3 py-1.5 text-xs">
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                          </div>
                        </div>
                      )}

                      {s.result && (
                        <details className="mt-2" open={s.status === 'failed'}>
                          <summary className="cursor-pointer text-[11px] text-slate-400">{s.status === 'failed' ? 'Error details' : 'Step output'}</summary>
                          <pre className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-2 text-[11px] text-slate-300">{s.result}</pre>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              </Card>

              {selected.result && (
                <Card title="Result" icon={<Check className="h-4 w-4 text-glow-cyan" />}>
                  <Markdown content={selected.result} />
                </Card>
              )}
              {selected.error && !selected.result && (
                <Card title="Mission error" icon={<ShieldAlert className="h-4 w-4 text-rose-300" />}>
                  <p className="whitespace-pre-wrap text-xs text-rose-200">{selected.error}</p>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function StatBar({ label, value, detail, icon }: { label: string; value: number; detail?: string; icon: React.ReactNode }) {
  const pct = Math.max(0, Math.min(100, value || 0))
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5">{icon}{label}</span>
        <span className="text-white">{Math.round(pct)}%</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-gradient-to-r from-glow-purple to-glow-cyan" style={{ width: `${pct}%` }} />
      </div>
      {detail && <p className="mt-1 text-[10px] text-slate-500">{detail}</p>}
    </div>
  )
}

function MiniCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2 text-center">
      <div className="text-base font-semibold text-white">{value}</div>
      <div className="text-[10px] text-slate-500">{label}</div>
    </div>
  )
}
