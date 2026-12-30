import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Radio, Volume2, VolumeX, Waves } from 'lucide-react'
import Avatar from '../components/Avatar'
import { Card, ErrorBox, Markdown, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { api, errorMessage } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'
import { useAkshuChat } from '../lib/useAkshuChat'
import { speak, speechRecognitionAvailable, startListening, stopSpeaking, type Listener } from '../lib/voice'

export default function Voice() {
  const { user } = useAuth()
  const [lang, setLang] = useState<Lang>(user?.language || 'en')
  const langRef = useRef<Lang>(lang)
  langRef.current = lang
  const voiceOutRef = useRef(true)
  const chat = useAkshuChat({
    onDone: (text, l) => {
      const resumeWake = () => {
        setState('idle')
        if (wakeModeRef.current) beginListening(true)
      }
      if (voiceOutRef.current) {
        setState('speaking')
        speak(text, l, true).finally(resumeWake)
      } else {
        resumeWake()
      }
    },
    onMemorySaved: (c) => setInfo(`Saved to memory: ${c}`),
  })
  const [state, setState] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle')
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [wakeMode, setWakeMode] = useState(false)
  const [voiceOut, setVoiceOut] = useState(true)
  const listenerRef = useRef<Listener | null>(null)
  const wakeRef = useRef(false)
  const wakeModeRef = useRef(false)
  const wakeWord = (user?.wake_word || 'hey akshu').toLowerCase()

  useEffect(() => {
    void api('/settings').then((s) => {
      setVoiceOut(s.voice_output)
      voiceOutRef.current = s.voice_output
    }).catch(() => {})
    return () => {
      wakeRef.current = false
      wakeModeRef.current = false
      listenerRef.current?.stop()
      stopSpeaking()
    }
  }, [])

  useEffect(() => {
    if (chat.streaming) setState('thinking')
  }, [chat.streaming])

  function beginListening(wake = false) {
    if (!speechRecognitionAvailable()) {
      setError('Speech recognition is not supported in this browser. Use Chrome or Edge for voice input.')
      return
    }
    setError('')
    wakeRef.current = wake
    setState('listening')
    const l = startListening(langRef.current, {
      onResult: (text, isFinal) => {
        setInterim(text)
        if (!isFinal || !text.trim()) return
        setInterim('')
        if (wake) {
          const lower = text.toLowerCase()
          const idx = lower.indexOf(wakeWord)
          if (idx === -1) return // waiting for the wake word
          const command = text.slice(idx + wakeWord.length).replace(/^[\s,.:;-]+/, '').trim()
          if (!command) {
            setInfo(`Wake word heard. Please say your request.`)
            return
          }
          // Keep wake mode ON so it listens again after the reply.
          wakeRef.current = false
          listenerRef.current?.stop()
          listenerRef.current = null
          sendCommand(command)
          return
        }
        listenerRef.current?.stop()
        listenerRef.current = null
        sendCommand(text.trim())
      },
      onError: (e) => {
        if (!wake) { setError(e); setState('idle') }
      },
      onEnd: () => {
        listenerRef.current = null
        if (wakeRef.current) {
          // Keep listening for the wake word
          setTimeout(() => { if (wakeRef.current) beginListening(true) }, 350)
        } else if (state === 'listening') {
          setState('idle')
        }
      },
    })
    if (l) listenerRef.current = l
    else { setState('idle'); wakeRef.current = false }
  }

  function sendCommand(text: string) {
    stopSpeaking()
    setInfo('')
    chat.send(text, lang)
  }

  function toggleMic() {
    if (state === 'listening' || wakeRef.current) {
      wakeRef.current = false
      wakeModeRef.current = false
      setWakeMode(false)
      listenerRef.current?.stop()
      listenerRef.current = null
      setState('idle')
      setInterim('')
      return
    }
    stopSpeaking()
    beginListening(false)
  }

  function toggleWake() {
    if (wakeMode) {
      wakeRef.current = false
      wakeModeRef.current = false
      setWakeMode(false)
      listenerRef.current?.stop()
      listenerRef.current = null
      stopSpeaking()
      setState('idle')
      return
    }
    wakeModeRef.current = true
    setWakeMode(true)
    beginListening(true)
  }

  function toggleVoiceOut() {
    const next = !voiceOut
    setVoiceOut(next)
    voiceOutRef.current = next
    if (!next) stopSpeaking()
  }

  const lastAssistant = [...chat.messages].reverse().find((m) => m.role === 'assistant')
  const lastUser = [...chat.messages].reverse().find((m) => m.role === 'user')
  const statusText =
    state === 'listening' ? t(lang, 'statusListening')
      : state === 'thinking' ? t(lang, 'statusThinking')
        : state === 'speaking' ? 'Speaking…'
          : t(lang, 'statusOnline')

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'voice')} subtitle="Talk to AKSHU in English, Hindi or Marathi." icon={<Waves className="h-5 w-5" />} />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Card className="flex flex-col items-center gap-5 py-8 text-center">
          <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${state === 'listening' ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300' : 'border-white/10 bg-white/[0.04] text-slate-300'}`}>
            <span className={`h-2 w-2 rounded-full ${state === 'listening' ? 'bg-emerald-400 animate-blink' : state === 'thinking' || state === 'speaking' ? 'bg-glow-purple animate-blink' : 'bg-glow-cyan'}`} />
            {statusText}
          </div>

          <Avatar size="hero" state={state === 'idle' ? 'idle' : state} />

          {interim && <p className="max-w-md text-sm italic text-slate-300">“{interim}”</p>}

          <button
            onClick={toggleMic}
            disabled={state === 'thinking' || state === 'speaking'}
            className={`relative flex h-20 w-20 items-center justify-center rounded-full transition-all disabled:opacity-60 ${state === 'listening' ? 'bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-[0_0_50px_rgba(52,211,153,0.6)]' : 'bg-gradient-to-br from-glow-purple to-glow-blue shadow-[0_0_40px_rgba(168,85,247,0.55)] hover:scale-105'}`}
            title={state === 'listening' ? t(lang, 'stop') : t(lang, 'listen')}
          >
            {state === 'listening' && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/30" />}
            {state === 'listening' ? <MicOff className="relative h-8 w-8 text-white" /> : <Mic className="relative h-8 w-8 text-white" />}
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <select value={lang} onChange={(e) => { setLang(e.target.value as Lang); api('/settings', { method: 'PATCH', json: { language: e.target.value } }).catch(() => {}) }} className="input w-auto px-3 py-2 text-xs">
              {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
            </select>
            <button onClick={toggleVoiceOut} className="btn-ghost text-xs">
              {voiceOut ? <Volume2 className="h-3.5 w-3.5 text-glow-cyan" /> : <VolumeX className="h-3.5 w-3.5" />}
              {voiceOut ? t(lang, 'voiceOn') : t(lang, 'voiceOff')}
            </button>
            <button onClick={toggleWake} className={`btn text-xs ${wakeMode ? 'border border-glow-purple/50 bg-glow-purple/20 text-white' : 'btn-ghost'}`}>
              <Radio className="h-3.5 w-3.5" /> Wake word {wakeMode ? 'ON' : 'OFF'}
            </button>
          </div>
          <p className="max-w-sm text-xs text-slate-500">
            Wake word mode listens for “{wakeWord}”. Say “{wakeWord}, what is the weather?”. Microphone audio is processed by your browser.
          </p>
          {wakeMode && state === 'listening' && !interim && <p className="text-xs text-glow-purple animate-pulse">Waiting for “{wakeWord}”…</p>}
          {info && <p className="text-xs text-emerald-300">{info}</p>}
        </Card>

        <Card title="Conversation" icon={<Mic className="h-4 w-4 text-glow-cyan" />} right={
          <button onClick={() => { chat.reset(); setInterim(''); setInfo('') }} className="text-xs text-glow-cyan hover:underline">New session</button>
        }>
          <div className="space-y-4">
            <ErrorBox message={error || chat.error} />
            {!lastUser && !lastAssistant ? (
              <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
                Tap the microphone and speak. Your words and AKSHU's reply will show here.
              </div>
            ) : (
              <>
                {lastUser && (
                  <div className="ml-auto max-w-[90%] rounded-2xl rounded-br-md bg-gradient-to-r from-glow-purple/40 to-glow-blue/30 px-4 py-3 text-sm text-white">
                    <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-300">You</div>
                    <p className="whitespace-pre-wrap">{lastUser.content}</p>
                  </div>
                )}
                {lastAssistant && (
                  <div className="rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                    <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                      <span>AKSHU AI</span>
                      <button onClick={() => speak(lastAssistant.content, (lastAssistant.language as Lang) || lang, true)} className="rounded p-1 hover:bg-white/10" title="Play again">
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {lastAssistant.actions && lastAssistant.actions.length > 0 && (
                      <div className="mb-2 space-y-2">
                        {lastAssistant.actions.map((a, ai) => (
                          <div key={ai} className={`rounded-xl border px-3 py-2 text-xs ${a.ok ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-rose-400/30 bg-rose-400/10 text-rose-200'}`}>
                            <div>{a.ok ? '✓' : '✕'} {a.message}</div>
                            {a.image && <img src={a.image} alt="Screen" className="mt-2 w-full rounded-lg border border-white/10" />}
                          </div>
                        ))}
                      </div>
                    )}
                    <Markdown content={lastAssistant.content || '…'} />
                  </div>
                )}
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
