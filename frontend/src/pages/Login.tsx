import { useState } from 'react'
import { Languages, Lock, Mail, User as UserIcon } from 'lucide-react'
import Avatar from '../components/Avatar'
import { ErrorBox } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

export default function Login() {
  const { login, register } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [lang, setLang] = useState<Lang>('en')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'login') await login(email.trim(), password)
      else await register(email.trim(), password, name.trim(), lang)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="grid w-full max-w-5xl gap-8 lg:grid-cols-2 lg:items-center">
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <Avatar size="hero" />
          <h1 className="mt-6 font-display text-4xl font-bold tracking-wider text-white">
            AKSHU <span className="bg-gradient-to-r from-glow-purple to-glow-cyan bg-clip-text text-transparent">AI</span>
          </h1>
          <p className="mt-2 text-slate-400">{t('en', 'tagline')}</p>
          <div className="mt-4 flex gap-2">
            {(['en', 'hi', 'mr'] as Lang[]).map((l) => (
              <span key={l} className="chip">{LANG_NAMES[l]}</span>
            ))}
          </div>
        </div>

        <form onSubmit={submit} className="glass-strong space-y-4 p-6 sm:p-8">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMode(m); setError('') }}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition ${mode === m ? 'bg-gradient-to-r from-glow-purple/40 to-glow-blue/30 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          {mode === 'register' && (
            <label className="block">
              <span className="label">Name</span>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                <input className="input pl-9" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={120} />
              </div>
            </label>
          )}

          <label className="block">
            <span className="label">Email</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
              <input className="input pl-9" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </div>
          </label>

          <label className="block">
            <span className="label">Password</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
              <input
                className="input pl-9"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />
            </div>
          </label>

          {mode === 'register' && (
            <label className="block">
              <span className="label">Preferred language</span>
              <div className="relative">
                <Languages className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                <select className="input pl-9" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
                  {(['en', 'hi', 'mr'] as Lang[]).map((l) => (
                    <option key={l} value={l} className="bg-navy-900">{LANG_NAMES[l]}</option>
                  ))}
                </select>
              </div>
            </label>
          )}

          <ErrorBox message={error} />

          <button type="submit" disabled={busy} className="btn-primary w-full py-3">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <p className="text-center text-xs text-slate-500">
            Your API keys stay on the server. AKSHU AI never sees them in the browser.
          </p>
        </form>
      </div>
    </div>
  )
}
