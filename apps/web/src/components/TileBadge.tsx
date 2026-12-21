import { ArrowDownToLine, Check, Radio, Star, Unplug } from 'lucide-react'
import { cn } from '@/lib/utils'

export type TileState = 'available' | 'requested' | 'stream' | 'checking' | 'offline' | 'watched'

const LABEL: Record<TileState, string> = { available: 'Available', requested: 'Requested', stream: 'Stream', checking: 'Checking…', offline: 'Offline', watched: 'Watched' }

/** A tile's corner pill: what the person has (their copy, a stream) or asked for. */
export default function TileBadge({ state, inline, row }: { state: TileState; /** In a row or a line of text, not a tile's corner. */ inline?: boolean; /** In a list's row: on phones the icon alone, the room is the title's. */ row?: boolean }) {
  const streams = state === 'stream' || state === 'checking'
  return (
    <span className={cn(!inline && 'absolute bottom-2 left-2', 'inline-flex flex-none items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] font-medium tracking-wide text-white/90 ring-1 ring-white/10', row && 'max-md:bg-transparent max-md:p-0 max-md:ring-0')}>
      {state === 'offline' ? (
        <ArrowDownToLine className="size-3 text-success" aria-hidden />
      ) : state === 'watched' ? (
        <Check className="size-3 text-success" aria-hidden />
      ) : streams ? (
        <Radio className={cn('size-3', state === 'stream' ? 'text-primary' : 'text-white/60')} aria-hidden />
      ) : (
        <span className={cn('size-1.5 rounded-full', state === 'available' ? 'bg-success' : 'bg-info')} aria-hidden />
      )}
      <span className={cn(row && 'max-md:sr-only')}>{LABEL[state]}</span>
    </span>
  )
}

/** A tile's top-right mark: the person watched it. */
export function WatchedMark() {
  return (
    <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/70 text-white" role="img" aria-label="Watched">
      <Check className="size-4" aria-hidden />
    </span>
  )
}

/** A tile's bottom-right pill: the provider's rating out of 10; none when it has no votes. */
export function RatingMark({ rating }: { rating: number | null | undefined }) {
  if (!rating) return null
  const score = rating.toFixed(1)
  return (
    <span data-rating className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] font-medium tracking-wide text-white/90 tabular-nums ring-1 ring-white/10" role="img" aria-label={`Rated ${score} out of 10`}>
      <Star className="size-3 fill-current text-warning" aria-hidden />
      {score}
    </span>
  )
}

/** A tile's top-left mark: its server doesn't answer (`label` says which). */
export function UnplugMark({ label }: { label: string }) {
  return (
    <span className="absolute top-2 left-2 grid size-6 place-items-center rounded-full bg-black/70 text-white" role="img" aria-label={label} title={label}>
      <Unplug className="size-3.5" aria-hidden />
    </span>
  )
}

/** A library item's pill: streaming titles say whether they stream or are being checked. */
export function streamState(item: { stream_state?: string | null }): TileState | null {
  return item.stream_state === 'available' ? 'stream' : item.stream_state === 'pending' ? 'checking' : null
}
