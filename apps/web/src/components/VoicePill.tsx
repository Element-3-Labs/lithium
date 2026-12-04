import { Mic } from 'lucide-react'
import { voice } from '@/lib/voice'

/** What's being heard while listening, and what was heard for a moment after. */
export default function VoicePill() {
  const now = voice.use()
  if (!now) return null
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed top-4 left-1/2 z-50 flex max-w-[min(90vw,36rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-surface-raised px-5 py-2.5 shadow-lg ring-1 ring-border">
      <Mic className={now.listening ? 'size-4 flex-none animate-pulse text-primary motion-reduce:animate-none' : 'size-4 flex-none text-muted-foreground'} aria-hidden="true" />
      <span className="truncate">{now.heard || (now.listening ? 'Listening… release to go' : '')}</span>
    </div>
  )
}
