export const API_BASE = '/api'
const TOKEN_KEY = 'akshu_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json()
    if (typeof data.detail === 'string') return data.detail
    if (Array.isArray(data.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg || 'Invalid input').join('. ')
    }
    return JSON.stringify(data.detail)
  } catch {
    return res.statusText || 'Request failed'
  }
}

export async function api<T = any>(path: string, options: RequestInit & { json?: any } = {}): Promise<T> {
  const { json, headers, ...rest } = options
  const token = getToken()
  const init: RequestInit = { ...rest, headers: { ...(headers || {}) } }
  if (token) (init.headers as Record<string, string>)['Authorization'] = `Bearer ${token}`
  if (json !== undefined) {
    ;(init.headers as Record<string, string>)['Content-Type'] = 'application/json'
    init.body = JSON.stringify(json)
  }
  const res = await fetch(API_BASE + path, init)
  if (res.status === 401) {
    setToken(null)
    throw new ApiError('Session expired. Reload the page.', 401)
  }
  if (!res.ok) throw new ApiError(await parseError(res), res.status)
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) return (await res.json()) as T
  return (await res.blob()) as unknown as T
}

export async function uploadFile<T = any>(path: string, form: FormData): Promise<T> {
  const token = getToken()
  const res = await fetch(API_BASE + path, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) throw new ApiError(await parseError(res), res.status)
  return (await res.json()) as T
}

export function chatWsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${API_BASE}/chat/ws?token=${encodeURIComponent(getToken() || '')}`
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    if (e.message.startsWith('permission_required:')) return e.message.replace('permission_required:', 'Permission needed:').trim()
    return e.message
  }
  return 'Something went wrong.'
}
