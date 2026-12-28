import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { API_BASE, api, getToken, setToken } from '../lib/api'
import type { Lang } from '../lib/i18n'

export interface User {
  id: number
  email: string
  name: string
  language: Lang
  voice_output?: boolean
  wake_word_enabled?: boolean
  wake_word?: string
  permissions?: { computer: boolean; browser: boolean; email_send: boolean; file_delete: boolean }
  llm_configured?: boolean
  smtp_configured?: boolean
}

interface AuthCtx {
  user: User | null
  ready: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, name: string, language: Lang) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
  setLanguage: (lang: Lang) => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)

  const enterLocal = useCallback(async () => {
    const res = await api<{ access_token: string }>('/auth/guest', { method: 'POST' })
    setToken(res.access_token)
  }, [])

  const refresh = useCallback(async () => {
    try {
      if (!getToken()) await enterLocal()
      const me = await api<User>('/settings')
      setUser(me)
    } catch {
      try {
        await enterLocal()
        const me = await api<User>('/settings')
        setUser(me)
      } catch {
        setUser(null)
      }
    }
  }, [enterLocal])

  useEffect(() => {
    refresh().finally(() => setReady(true))
  }, [refresh])

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<{ access_token: string }>('/auth/login', { method: 'POST', json: { email, password } })
    setToken(res.access_token)
    await refresh()
  }, [refresh])

  const register = useCallback(async (email: string, password: string, name: string, language: Lang) => {
    await api('/auth/register', { method: 'POST', json: { email, password, name, language } })
    const res = await api<{ access_token: string }>('/auth/login', { method: 'POST', json: { email, password } })
    setToken(res.access_token)
    await refresh()
  }, [refresh])

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  const setLanguage = useCallback(async (lang: Lang) => {
    const updated = await api<User>('/settings', { method: 'PATCH', json: { language: lang } })
    setUser(updated)
  }, [])

  return <Ctx.Provider value={{ user, ready, login, register, logout, refresh, setLanguage }}>{children}</Ctx.Provider>
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export { API_BASE }
