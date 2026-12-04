import { Check, LoaderCircle, Mic } from 'lucide-react'
import { type VoiceState, voice } from '@/lib/voice'
import { cn } from '@/lib/utils'

/** A voice command's progress: heard live, worked out (a spinner), then what it did. */
export function VoiceProgress({ state, className }: { state: VoiceState; className?: string }) {
  const icon =
    state.phase === 'listening' ? (
      <Mic className="size-4 flex-none animate-pulse text-primary motion-reduce:animate-none" aria-hidden="true" />
    ) : state.phase === 'working' ? (
      <LoaderCircle className="size-4 flex-none animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
    ) : (
      <Check className="size-4 flex-none text-primary" aria-hidden="true" />
    )
  const text = state.phase === 'done' ? (state.result ?? state.heard) : state.heard || (state.phase === 'listening' ? 'Listening… release to go' : 'Working…')
  return (
    <div role="status" aria-live="polite" className={cn('flex items-center gap-3', className)}>
      {icon}
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{text}</span>
        {state.phase === 'done' && state.result && state.heard && <span className="truncate text-xs text-muted-foreground">“{state.heard}”</span>}
      </span>
    </div>
  )
}

/** The voice island at the top of the window. */
export default function VoicePill() {
  const now = voice.use()
  if (!now) return null
  return <VoiceProgress state={now} className="pointer-events-none fixed top-4 left-1/2 z-50 max-w-[min(90vw,36rem)] -translate-x-1/2 rounded-full bg-surface-raised px-5 py-2.5 shadow-lg ring-1 ring-border" />
}
