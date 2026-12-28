import { useEffect, useState } from 'react'
import { Check, Save, Shield, ShieldAlert, Trash2, User as UserIcon, Volume2 } from 'lucide-react'
import { Card, ErrorBox, Field, Notice, PageHeader } from '../components/ui'
import { useAuth, type User } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'
import { speak } from '../lib/voice'

const PERM_INFO: { key: keyof NonNullable<User['permissions']>; label: string; desc: string }[] = [
  { key: 'computer', label: 'Computer control', desc: 'Open apps, open URLs and type text on this computer.' },
  { key: 'browser', label: 'Browser navigation', desc: 'Let agents read pages you give them.' },
  { key: 'email_send', label: 'Send emails', desc: 'Allow AKSHU to send an email after you confirm.' },
  { key: 'file_delete', label: 'Delete files', desc: 'Allow AKSHU to delete an uploaded file after you confirm.' },
]

const DEFAULT_PERMS = { computer: false, browser: false, email_send: false, file_delete: false }

export default function Settings() {
  const { user, refresh } = useAuth()
  const [name, setName] = useState(user?.name || '')
  const [language, setLanguage] = useState<Lang>(user?.language || 'en')
  const [voiceOutput, setVoiceOutput] = useState(user?.voice_output ?? true)
  const [wakeEnabled, setWakeEnabled] = useState(user?.wake_word_enabled ?? false)
  const [wakeWord, setWakeWord] = useState(user?.wake_word || 'hey akshu')
  const [perms, setPerms] = useState({ ...DEFAULT_PERMS, ...(user?.permissions || {}) })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    setName(user.name); setLanguage(user.language); setVoiceOutput(user.voice_output ?? true)
    setWakeEnabled(user.wake_word_enabled ?? false); setWakeWord(user.wake_word || 'hey akshu')
    setPerms({ ...DEFAULT_PERMS, ...(user.permissions || {}) })
  }, [user])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setError(''); setSaved(false)
    try {
      await api('/settings', { method: 'PATCH', json: {
        name: name.trim(), language, voice_output: voiceOutput, wake_word_enabled: wakeEnabled, wake_word: wakeWord.trim(), permissions: perms,
      } })
      await refresh()
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err) { setError(errorMessage(err)) } finally { setSaving(false) }
  }

  async function deleteData() {
    if (!window.confirm('Delete ALL your data (chats, memories, files, tasks, events, emails, activity)? Your account stays.')) return
    try { await api('/settings/data', { method: 'DELETE' }); alert('All data deleted.') } catch (e) { setError(errorMessage(e)) }
  }

  async function deleteAccount() {
    if (!window.confirm('Delete your account and ALL data? This cannot be undone.')) return
    if (!window.confirm('Are you sure? This is permanent.')) return
    try { await api('/settings/account', { method: 'DELETE' }); await refresh(); alert('Account deleted. A fresh local workspace was created.') } catch (e) { setError(errorMessage(e)) }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title={t(language, 'settings')} subtitle="Your profile, language, voice and what AKSHU is allowed to do." icon={<Shield className="h-5 w-5" />} />

      <ErrorBox message={error} />
      {user && (!user.llm_configured || !user.smtp_configured) && (
        <Notice>
          Server status: AI key {user.llm_configured ? 'is set' : 'is NOT set'} · Email sending {user.smtp_configured ? 'is set up' : 'is NOT set up'}.
          Add keys in <code>backend/.env</code> on the server. They are never stored in the app.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile" icon={<UserIcon className="h-4 w-4 text-glow-cyan" />}>
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
            </Field>

            <Field label="Reply language">
              <select className="input" value={language} onChange={(e) => setLanguage(e.target.value as Lang)}>
                {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
              </select>
            </Field>
            <p className="text-[11px] text-slate-500">AKSHU still auto-detects the language of each message. This is the default.</p>
          </div>
        </Card>

        <Card title="Voice" icon={<Volume2 className="h-4 w-4 text-glow-purple" />}>
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div>
                <p className="text-sm text-slate-200">Speak replies aloud</p>
                <p className="text-[11px] text-slate-500">AKSHU reads her answers with a female voice.</p>
              </div>
              <input type="checkbox" className="h-4 w-4 accent-cyan-400" checked={voiceOutput} onChange={(e) => setVoiceOutput(e.target.checked)} />
            </label>
            <button type="button" className="btn-ghost text-xs" onClick={() => speak(language === 'hi' ? 'नमस्ते, मैं आपकी AKSHU AI हूँ।' : language === 'mr' ? 'नमस्कार, मी तुमची AKSHU AI आहे.' : 'Hello, I am your AKSHU AI.', language)}>
              <Volume2 className="h-3.5 w-3.5" /> Test voice
            </button>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div>
                <p className="text-sm text-slate-200">Wake word</p>
                <p className="text-[11px] text-slate-500">Listen for a word in the Voice Assistant. Uses your browser microphone.</p>
              </div>
              <input type="checkbox" className="h-4 w-4 accent-cyan-400" checked={wakeEnabled} onChange={(e) => setWakeEnabled(e.target.checked)} />
            </label>
            <Field label="Wake word">
              <input className="input" value={wakeWord} onChange={(e) => setWakeWord(e.target.value)} maxLength={60} placeholder="hey akshu" />
            </Field>
          </div>
        </Card>
      </div>

      <Card title="Permissions and security" icon={<ShieldAlert className="h-4 w-4 text-amber-300" />}>
        <p className="mb-4 text-xs text-slate-400">All sensitive actions are OFF by default. AKSHU asks you to confirm each action, and every action is logged in Activity History.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {PERM_INFO.map((p) => (
            <label key={p.key} className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 hover:border-white/15">
              <div>
                <p className="text-sm font-medium text-slate-200">{p.label}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{p.desc}</p>
              </div>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-cyan-400" checked={!!perms[p.key]} onChange={(e) => setPerms({ ...perms, [p.key]: e.target.checked })} />
            </label>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={saving}><Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save settings'}</button>
        {saved && <span className="flex items-center gap-1 text-sm text-emerald-300"><Check className="h-4 w-4" /> Settings saved</span>}
      </div>

      <Card title="Your data" icon={<Trash2 className="h-4 w-4 text-rose-300" />}>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={deleteData} className="btn-danger text-xs"><Trash2 className="h-3.5 w-3.5" /> Delete all my data</button>
          <button type="button" onClick={deleteAccount} className="btn-danger text-xs"><Trash2 className="h-3.5 w-3.5" /> Delete my account</button>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">“Delete all my data” removes chats, memories, files, tasks, reminders, events, email drafts and activity history.</p>
      </Card>
    </form>
  )
}
