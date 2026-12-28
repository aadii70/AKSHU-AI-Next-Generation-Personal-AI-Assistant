import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Brain, MessageSquarePlus, Mic, MicOff, Send, Square, Trash2, Volume2, VolumeX } from 'lucide-react'
import Avatar from '../components/Avatar'
import { Card, EmptyState, ErrorBox, Markdown, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'
import { useAkshuChat } from '../lib/useAkshuChat'
import { speak, speechRecognitionAvailable, startListening, stopSpeaking, type Listener } from '../lib/voice'

export default function Chat() {
  const { user } = useAuth()
  const nav = useNavigate()
  const location = useLocation() as any
  const lang: Lang = user?.language || 'en'
  const chat = useAkshuChat({
    onDone: (text, l) => {
      if (voiceOutRef.current) speak(text, l, true)
    },
  })
  const voiceOutRef = useRef(user?.voice_output ?? true)
  const [convs, setConvs] = useState<any[]>([])
  const [loadingConvs, setLoadingConvs] = useState(true)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [input, setInput] = useState('')
  const [langChoice, setLangChoice] = useState<'auto' | Lang>('auto')
  const [listening, setListening] = useState(false)
  const [listener, setListener] = useState<Listener | null>(null)
  const [voiceOut, setVoiceOut] = useState(user?.voice_output ?? true)
  const [listErr, setListErr] = useState('')
  const [listError, setListError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const didInit = useRef(false)

  useEffect(() => { voiceOutRef.current = voiceOut }, [voiceOut])
  useEffect(() => { if (user?.voice_output !== undefined) setVoiceOut(user.voice_output) }, [user?.voice_output])

  async function loadConvs() {
    try {
      setConvs(await api('/chat/conversations'))
    } catch (e) { setListError(errorMessage(e)) } finally { setLoadingConvs(false) }
  }

  useEffect(() => { loadConvs() }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat.messages, chat.streaming])

  // Open conversation or send prompt passed from Dashboard
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    const state = location.state || {}
    if (state.conversationId) {
      openConversation(state.conversationId)
    } else if (state.prompt) {
      chat.send(String(state.prompt), 'auto')
    }
    nav(location.pathname, { replace: true, state: null })
    return () => { stopSpeaking() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // refresh conversation list when a new chat gets its id/title
  useEffect(() => {
    if (chat.title) loadConvs()
  }, [chat.title])

  async function openConversation(id: number) {
    stopSpeaking()
    chat.stop()
    setLoadingMsgs(true)
    try {
      const msgs = await api(`/chat/conversations/${id}/messages`)
      const conv = convs.find((c) => c.id === id)
      await chat.load(id, msgs.map((m: any) => ({ role: m.role, content: m.content, language: m.language })), conv?.title)
    } catch (e) { chat.setError(errorMessage(e)) } finally { setLoadingMsgs(false) }
  }

  async function deleteConversation(id: number, e: React.MouseEvent) {
    e.stopPropagation()
    try {
      await api(`/chat/conversations/${id}`, { method: 'DELETE' })
      if (chat.conversationId === id) chat.reset()
      setConvs((c) => c.filter((x) => x.id !== id))
    } catch (err) { setListError(errorMessage(err)) }
  }

  function toggleMic() {
    if (listening) {
      listener?.stop()
      setListener(null)
      setListening(false)
      return
    }
    if (!speechRecognitionAvailable()) {
      setListErr('Speech recognition is not supported in this browser. Use Chrome or Edge.')
      return
    }
    setListErr('')
    const l = startListening(langChoice === 'auto' ? lang : langChoice, {
      onResult: (text, isFinal) => {
        setInput(text)
        if (isFinal && text.trim()) {
          setInput('')
          chat.send(text, langChoice)
        }
      },
      onError: (e) => { setListErr(e); setListening(false) },
      onEnd: () => { setListening(false); setListener(null) },
    })
    if (l) { setListener(l); setListening(true) }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const text = input.trim()
    if (!text || chat.streaming) return
    setInput('')
    chat.send(text, langChoice)
  }

  function toggleVoiceOut() {
    const next = !voiceOut
    setVoiceOut(next)
    if (!next) stopSpeaking()
    voiceOutRef.current = next
    api('/settings', { method: 'PATCH', json: { voice_output: next } }).catch(() => {})
  }

  const hasMessages = chat.messages.length > 0

  return (
    <div className="flex h-[calc(100vh-6rem)] flex-col gap-4 lg:h-[calc(100vh-4rem)]">
      <PageHeader title={t(lang, 'chat')} subtitle="AKSHU understands English, Hindi and Marathi. It replies in your language." icon={<MessageSquarePlus className="h-5 w-5" />} />

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[280px_1fr]">
        {/* Conversations */}
        <Card className="hidden min-h-0 flex-col overflow-hidden lg:flex" title={t(lang, 'recentChats')}>
          <button onClick={() => { chat.reset(); setInput('') }} className="btn-primary mb-3 w-full text-xs">
            <MessageSquarePlus className="h-4 w-4" /> {t(lang, 'newChat')}
          </button>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {loadingConvs ? <Spinner /> : convs.length === 0 ? (
              <EmptyState title="No conversations yet" />
            ) : convs.map((c) => (
              <div
                key={c.id}
                onClick={() => openConversation(c.id)}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm transition ${chat.conversationId === c.id ? 'border border-white/10 bg-gradient-to-r from-glow-purple/25 to-transparent text-white' : 'text-slate-400 hover:bg-white/[0.05] hover:text-white'}`}
              >
                <span className="truncate">{c.title}</span>
                <button onClick={(e) => deleteConversation(c.id, e)} className="shrink-0 rounded p-1 text-slate-500 opacity-0 transition hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </Card>

        {/* Chat panel */}
        <div className="glass flex min-h-0 flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar size="sm" state={chat.streaming ? 'thinking' : listening ? 'listening' : 'idle'} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">AKSHU AI</div>
                <div className="truncate text-xs text-slate-500">{chat.title || t(lang, 'newChat')}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select value={langChoice} onChange={(e) => setLangChoice(e.target.value as any)} className="input w-auto px-2 py-1.5 text-xs" title="Reply language">
                <option value="auto">Auto</option>
                {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
              </select>
              <button onClick={toggleVoiceOut} className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10" title={voiceOut ? t(lang, 'voiceOff') : t(lang, 'voiceOn')}>
                {voiceOut ? <Volume2 className="h-4 w-4 text-glow-cyan" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button onClick={() => { chat.reset(); setInput('') }} className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10" title={t(lang, 'newChat')}>
                <MessageSquarePlus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
            {loadingMsgs ? <Spinner /> : !hasMessages ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <Avatar size="lg" />
                <div>
                  <h3 className="text-lg font-semibold text-white">Namaste! I am AKSHU.</h3>
                  <p className="mt-1 max-w-md text-sm text-slate-400">
                    Ask me anything. Try: “Explain quantum computing simply”, “मुझे आज के लिए एक योजना बनाओ”, or “Say 'remember that I love filter coffee'”.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {['What can you do?', 'Open calculator', 'Take a screenshot', 'Explain photosynthesis in simple words'].map((s) => (
                    <button key={s} onClick={() => chat.send(s, 'auto')} className="chip hover:border-glow-cyan/40 hover:text-white">{s}</button>
                  ))}
                </div>
              </div>
            ) : (
              chat.messages.map((m, i) => (
                <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {m.role === 'assistant' && <Avatar size="sm" state={chat.streaming && i === chat.messages.length - 1 ? 'thinking' : 'idle'} className="mt-1" />}
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.role === 'user' ? 'rounded-br-md bg-gradient-to-r from-glow-purple/40 to-glow-blue/30 text-white shadow-[0_0_20px_rgba(168,85,247,0.2)]' : 'rounded-bl-md border border-white/[0.07] bg-white/[0.03]'}`}>
                    {m.role === 'assistant' ? (
                      <>
                        {m.actions && m.actions.length > 0 && (
                          <div className="mb-2 space-y-2">
                            {m.actions.map((a, ai) => (
                              <div key={ai} className={`rounded-xl border px-3 py-2 text-xs ${a.ok ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-rose-400/30 bg-rose-400/10 text-rose-200'}`}>
                                <div>{a.ok ? '✓' : '✕'} {a.message}</div>
                                {a.image && <img src={a.image} alt="Screen" className="mt-2 w-full rounded-lg border border-white/10" />}
                              </div>
                            ))}
                          </div>
                        )}
                        {m.content ? <Markdown content={m.content} /> : <span className="inline-flex items-center gap-2 text-slate-400"><span className="h-2 w-2 animate-blink rounded-full bg-glow-cyan" /> {t(lang, 'statusThinking')}</span>}
                      </>
                    ) : (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-white/[0.06] p-3 sm:p-4">
            <ErrorBox message={chat.error || listErr || listError} />
            {listening && <div className="mb-2 text-xs text-emerald-300 animate-pulse">🎙️ {t(lang, 'listening')}</div>}
            <form onSubmit={submit} className="mt-2 flex items-end gap-2">
              <textarea
                rows={1}
                className="input max-h-40 flex-1 resize-none"
                placeholder={t(lang, 'askAnything')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(e as any) }
                }}
                maxLength={12000}
              />
              <button type="button" onClick={toggleMic} className={`btn h-11 w-11 shrink-0 p-0 ${listening ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-300' : 'btn-ghost'}`} title={t(lang, 'listen')}>
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              {chat.streaming ? (
                <button type="button" onClick={chat.stop} className="btn h-11 w-11 shrink-0 border border-rose-500/30 bg-rose-500/10 p-0 text-rose-300" title={t(lang, 'stop')}>
                  <Square className="h-4 w-4" />
                </button>
              ) : (
                <button type="submit" disabled={!input.trim()} className="btn-primary h-11 w-11 shrink-0 p-0" title={t(lang, 'send')}>
                  <Send className="h-4 w-4" />
                </button>
              )}
            </form>
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Brain className="h-3 w-3" /> Memories are used automatically. Say “remember that …” to save one.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
