import { useState } from 'react'

type AvatarState = 'idle' | 'thinking' | 'listening' | 'speaking'

const SIZES: Record<string, string> = {
  sm: 'h-10 w-10',
  md: 'h-20 w-20',
  lg: 'h-40 w-40',
  xl: 'h-60 w-60 sm:h-72 sm:w-72',
  hero: 'h-56 w-56 sm:h-72 sm:w-72 lg:h-80 lg:w-80',
  stage: 'h-64 w-64 sm:h-80 sm:w-80 lg:h-[380px] lg:w-[380px] 2xl:h-[440px] 2xl:w-[440px]',
  compact: 'h-24 w-24 sm:h-28 sm:w-28 lg:h-36 lg:w-36 [@media(min-width:1024px)_and_(max-height:899px)]:h-24 [@media(min-width:1024px)_and_(max-height:899px)]:w-24',
}

/**
 * AKSHU AI avatar.
 * The official image must be saved as frontend/public/avatar.png.
 * The image is never modified or regenerated; only glow effects are added around it.
 */
export default function Avatar({ size = 'md', state = 'idle', className = '' }: { size?: keyof typeof SIZES; state?: AvatarState; className?: string }) {
  const [failed, setFailed] = useState(false)
  const ringColor =
    state === 'listening'
      ? 'from-emerald-400/70 via-cyan-400/40 to-emerald-400/70'
      : state === 'thinking'
        ? 'from-glow-purple/80 via-glow-blue/50 to-glow-purple/80'
        : state === 'speaking'
          ? 'from-glow-cyan/80 via-glow-blue/50 to-glow-purple/80'
          : 'from-glow-purple/50 via-glow-cyan/30 to-glow-blue/50'

  return (
    <div className={`relative inline-flex shrink-0 items-center justify-center ${SIZES[size]} ${className}`}>
      {/* Outer glow */}
      <div className={`pointer-events-none absolute -inset-[14%] rounded-full bg-gradient-to-tr ${ringColor} blur-2xl opacity-60 animate-pulseGlow`} />
      {size !== 'sm' && (
        <>
          <div className={`pointer-events-none absolute -inset-[6%] rounded-full border border-white/10 ${state === 'thinking' ? 'animate-spinSlow' : ''}`}>
            <span className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-glow-cyan shadow-[0_0_12px_#22d3ee]" />
            <span className="absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-glow-purple shadow-[0_0_10px_#a855f7]" />
          </div>
          <div className={`pointer-events-none absolute -inset-[12%] rounded-full border border-dashed border-white/[0.07] ${state === 'thinking' || state === 'listening' ? 'animate-spinSlow' : ''}`} />
        </>
      )}
      {/* Gradient ring */}
      <div className={`relative h-full w-full rounded-full bg-gradient-to-tr ${ringColor} p-[2px] shadow-[0_0_30px_rgba(168,85,247,0.35)]`}>
        <div className="relative h-full w-full overflow-hidden rounded-full bg-navy-950">
          {failed ? (
            <img src="/avatar-fallback.svg" alt="AKSHU AI" className="h-full w-full object-cover" draggable={false} />
          ) : (
            <img
              src="/avatar.png"
              alt="AKSHU AI"
              className={`h-full w-full object-cover ${state === 'speaking' ? 'animate-float' : ''}`}
              draggable={false}
              onError={() => setFailed(true)}
            />
          )}
          {/* Subtle scan shine */}
          <div className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.14),transparent_45%)]" />
        </div>
      </div>
      {size === 'sm' && (
        <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-navy-950 ${state === 'listening' ? 'bg-emerald-400' : state === 'thinking' || state === 'speaking' ? 'bg-glow-purple' : 'bg-glow-cyan'}`} />
      )}
    </div>
  )
}
