import { useRef, useState } from 'react'
import { Eye, ImagePlus, ScanText, Upload, X } from 'lucide-react'
import { Card, ErrorBox, Markdown, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { errorMessage, uploadFile } from '../lib/api'
import { LANG_NAMES, t, type Lang } from '../lib/i18n'

const PRESETS = [
  { label: 'Describe image', prompt: 'Describe this image in detail.' },
  { label: 'Extract text (OCR)', prompt: 'Extract all the text from this image. Keep the layout and formatting as much as possible.' },
  { label: 'Explain diagram', prompt: 'Explain this diagram step by step, including its components and how they relate.' },
  { label: 'Summarize document', prompt: 'Read this document image and give a short summary with the key points.' },
]

export default function Vision() {
  const { user } = useAuth()
  const lang: Lang = user?.language || 'en'
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [prompt, setPrompt] = useState('Describe this image in detail. If it has text, extract it.')
  const [langChoice, setLangChoice] = useState<string>('auto')
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  function pick(f: File | null) {
    setError('')
    setAnswer('')
    if (!f) return
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.type)) {
      setError('Only PNG, JPEG, WEBP and GIF images are supported.')
      return
    }
    if (f.size > 8 * 1024 * 1024) {
      setError('Image is larger than 8 MB.')
      return
    }
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  async function analyze(e: React.FormEvent) {
    e.preventDefault()
    if (!file || busy) return
    setBusy(true)
    setError('')
    setAnswer('')
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('prompt', prompt)
      form.append('language', langChoice)
      const res = await uploadFile<{ answer: string }>('/vision/analyze', form)
      setAnswer(res.answer)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t(lang, 'vision')} subtitle="Upload an image and ask AKSHU to describe it, read text or explain diagrams." icon={<Eye className="h-5 w-5" />} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Image" icon={<ImagePlus className="h-4 w-4 text-glow-cyan" />}>
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => pick(e.target.files?.[0] || null)} />
          {!preview ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0] || null) }}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-14 text-slate-400 transition hover:border-glow-cyan/50 hover:text-slate-200"
            >
              <Upload className="h-8 w-8 text-glow-cyan" />
              <span className="text-sm font-medium">Click or drop an image here</span>
              <span className="text-xs text-slate-500">PNG, JPEG, WEBP, GIF · up to 8 MB</span>
            </button>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-white/10">
                <img src={preview} alt="Uploaded" className="max-h-80 w-full object-contain bg-black/40" />
                <button type="button" onClick={() => { setFile(null); setPreview(''); setAnswer('') }} className="absolute right-2 top-2 rounded-lg bg-black/60 p-1.5 text-slate-200 hover:bg-black/80">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="truncate text-xs text-slate-500">{file?.name}</p>
            </div>
          )}

          <form onSubmit={analyze} className="mt-4 space-y-3">
            <div>
              <span className="label">Ask about the image</span>
              <textarea className="input min-h-[80px] resize-y" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000} required />
            </div>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button key={p.label} type="button" onClick={() => setPrompt(p.prompt)} className="chip hover:border-glow-cyan/40 hover:text-white">{p.label}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <select className="input w-auto px-3 py-2 text-xs" value={langChoice} onChange={(e) => setLangChoice(e.target.value)}>
                <option value="auto">Auto language</option>
                {(['en', 'hi', 'mr'] as Lang[]).map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
              </select>
              <button className="btn-primary flex-1" disabled={!file || busy}>
                <ScanText className="h-4 w-4" /> {busy ? 'Analyzing…' : 'Analyze image'}
              </button>
            </div>
            <ErrorBox message={error} />
          </form>
        </Card>

        <Card title="AKSHU's answer" icon={<Eye className="h-4 w-4 text-glow-purple" />}>
          {busy ? (
            <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-glow-purple/30 border-t-glow-cyan" />
              <span className="text-sm">Looking at the image…</span>
            </div>
          ) : answer ? (
            <Markdown content={answer} />
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 py-16 text-center text-sm text-slate-500">
              Upload an image and press “Analyze image”. The answer will appear here.
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
