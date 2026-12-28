import { API_BASE, getToken } from './api'
import type { Lang } from './i18n'

// ---------- Speech recognition (Web Speech API) ----------
type AnySpeechRecognition = any

export function speechRecognitionAvailable(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
}

export interface Listener {
  stop: () => void
}

export function startListening(
  lang: Lang,
  handlers: { onResult: (text: string, isFinal: boolean) => void; onError?: (e: string) => void; onEnd?: () => void },
): Listener | null {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!Ctor) {
    handlers.onError?.('Speech recognition is not supported in this browser. Use Chrome or Edge.')
    return null
  }
  const rec: AnySpeechRecognition = new Ctor()
  rec.lang = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-IN'
  rec.interimResults = true
  rec.continuous = false
  rec.maxAlternatives = 1
  let stopped = false
  rec.onresult = (event: any) => {
    let text = ''
    let isFinal = false
    for (let i = event.resultIndex; i < event.results.length; i++) {
      text += event.results[i][0].transcript
      if (event.results[i].isFinal) isFinal = true
    }
    handlers.onResult(text.trim(), isFinal)
  }
  rec.onerror = (event: any) => {
    if (event.error === 'no-speech') return
    if (event.error === 'aborted') return
    handlers.onError?.(
      event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone permission was blocked. Allow the microphone in your browser.'
        : `Speech recognition error: ${event.error}`,
    )
  }
  rec.onend = () => {
    if (!stopped) handlers.onEnd?.()
  }
  try {
    rec.start()
  } catch {
    handlers.onError?.('Could not start the microphone.')
    return null
  }
  return { stop: () => { stopped = true; try { rec.abort() } catch {} } }
}

// ---------- Text to speech ----------
let currentAudio: HTMLAudioElement | null = null

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause()
    currentAudio = null
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

function browserSpeak(text: string, lang: Lang) {
  if (!('speechSynthesis' in window)) return
  const langCode = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-IN'
  const voices = window.speechSynthesis.getVoices()
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code block ').slice(0, 3000))
  u.lang = langCode
  const match = voices.find((v) => v.lang.toLowerCase().startsWith(langCode.toLowerCase())) ||
    voices.find((v) => lang === 'mr' && (v.lang.toLowerCase().startsWith('hi') || v.lang.toLowerCase().startsWith('mr'))) ||
    voices.find((v) => lang === 'hi' && v.lang.toLowerCase().startsWith('hi'))
  if (match) u.voice = match
  u.rate = 1
  u.pitch = 1.05
  window.speechSynthesis.speak(u)
}

/** Speak with server neural TTS (edge-tts). Fall back to the browser voice. */
export async function speak(text: string, lang: Lang, preferServer = true): Promise<void> {
  stopSpeaking()
  const clean = text.replace(/[#*_`>]/g, ' ').slice(0, 4000)
  if (!clean.trim()) return
  if (preferServer) {
    try {
      const res = await fetch(API_BASE + '/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken() || ''}` },
        body: JSON.stringify({ text: clean, language: lang }),
      })
      if (res.ok) {
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const audio = new Audio(url)
        currentAudio = audio
        audio.onended = () => URL.revokeObjectURL(url)
        await audio.play()
        return
      }
    } catch {
      // fall through to browser TTS
    }
  }
  browserSpeak(text.slice(0, 3000), lang)
}
