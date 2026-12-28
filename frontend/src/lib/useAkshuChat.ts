import { useCallback, useRef, useState } from 'react'
import { chatWsUrl } from './api'
import type { Lang } from './i18n'

export interface ChatAction {
  action: string
  ok: boolean
  message: string
  width?: number
  height?: number
  image?: string
}

export interface Msg {
  role: 'user' | 'assistant'
  content: string
  language?: string
  actions?: ChatAction[]
}

interface Options {
  onDone?: (text: string, language: Lang) => void
  onMemorySaved?: (content: string) => void
}

/** Streaming chat hook backed by the /api/chat/ws WebSocket. */
export function useAkshuChat(opts: Options = {}) {
  const [messages, setMessages] = useState<Msg[]>([])
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState('')
  const wsRef = useRef<WebSocket | null>(null)
  const fullRef = useRef('')
  const langRef = useRef<Lang>('en')
  const optsRef = useRef(opts)
  optsRef.current = opts

  const closeWs = useCallback((stop = false) => {
    const ws = wsRef.current
    wsRef.current = null
    if (!ws) return
    if (stop && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type: 'stop' })) } catch {}
    }
    try { ws.close() } catch {}
  }, [])

  const stop = useCallback(() => {
    closeWs(true)
    setStreaming(false)
  }, [closeWs])

  const reset = useCallback(() => {
    closeWs()
    setMessages([])
    setConversationId(null)
    setTitle('')
    setError('')
    setStreaming(false)
    fullRef.current = ''
  }, [closeWs])

  const load = useCallback(async (id: number, msgs: Msg[], t?: string) => {
    closeWs()
    setConversationId(id)
    setMessages(msgs)
    setTitle(t || '')
    setError('')
    setStreaming(false)
    fullRef.current = ''
  }, [closeWs])

  const send = useCallback((text: string, language: string = 'auto') => {
    const msg = text.trim()
    if (!msg || streaming) return
    setError('')
    fullRef.current = ''
    setMessages((m) => [...m, { role: 'user', content: msg }, { role: 'assistant', content: '' }])
    setStreaming(true)

    const ws = new WebSocket(chatWsUrl())
    wsRef.current = ws
    let finished = false

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'chat', conversation_id: conversationId, message: msg, language }))
    }
    ws.onmessage = (ev) => {
      let data: any
      try { data = JSON.parse(ev.data) } catch { return }
      if (data.type === 'start') {
        setConversationId(data.conversation_id)
        setTitle(data.title)
        langRef.current = data.language
      } else if (data.type === 'token') {
        fullRef.current += data.content
        const snapshot = fullRef.current
        setMessages((m) => {
          const copy = [...m]
          copy[copy.length - 1] = { ...copy[copy.length - 1], content: snapshot }
          return copy
        })
      } else if (data.type === 'action') {
        const act: ChatAction = data.action
        setMessages((m) => {
          const copy = [...m]
          const last = copy[copy.length - 1]
          if (!last || last.role !== 'assistant') return copy
          copy[copy.length - 1] = { ...last, actions: [...(last.actions || []), act] }
          return copy
        })
      } else if (data.type === 'memory_saved') {
        optsRef.current.onMemorySaved?.(data.memory.content)
      } else if (data.type === 'done') {
        finished = true
        setConversationId(data.conversation_id)
        setTitle(data.title)
        setStreaming(false)
        wsRef.current = null
        try { ws.close() } catch {}
        optsRef.current.onDone?.(fullRef.current, data.language)
      } else if (data.type === 'error') {
        finished = true
        setError(data.message || 'Chat failed.')
        setStreaming(false)
        wsRef.current = null
        setMessages((m) => {
          const copy = [...m]
          if (copy.length && copy[copy.length - 1].role === 'assistant' && !copy[copy.length - 1].content) copy.pop()
          return copy
        })
        try { ws.close() } catch {}
      }
    }
    ws.onerror = () => {
      if (!finished) {
        setError('Could not reach the chat server. Is the backend running?')
        setStreaming(false)
      }
    }
    ws.onclose = () => {
      if (!finished) {
        setStreaming(false)
        if (wsRef.current === ws) wsRef.current = null
        if (fullRef.current) optsRef.current.onDone?.(fullRef.current, langRef.current)
      }
    }
  }, [conversationId, streaming])

  return { messages, conversationId, title, streaming, error, send, stop, reset, load, setError }
}
