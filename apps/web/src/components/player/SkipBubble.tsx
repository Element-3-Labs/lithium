import { formatDuration, type SkipTally, skipLabel } from '@lithium/core'
import { RotateCcw, RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'

/** "−10 s" or "+30 s" in the middle of the skip's side, adding up while skips follow each other, and the time it lands on. */
export default function SkipBubble({ tally }: { tally: SkipTally }) {
  const back = tally.total < 0
  const Icon = back ? RotateCcw : RotateCw
  return (
    <div data-testid="skip-bubble" role="status" className={cn('pointer-events-none absolute top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2', back ? 'left-1/6' : 'left-5/6')}>
      <span className="flex items-center gap-2 rounded-full bg-black/70 px-5 py-3 text-white">
        <Icon className="size-7" aria-hidden />
        <span className="text-2xl font-semibold tabular-nums">{skipLabel(tally.total)}</span>
      </span>
      <span className="text-sm text-white/70 tabular-nums [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">{formatDuration(tally.target)}</span>
    </div>
  )
}
