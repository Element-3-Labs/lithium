import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import type { PlayerNext } from './types'

const SECONDS = 10

/**
 * "Up next" near the end of an episode: plays the next one when the countdown ends, unless
 * cancelled. Without a countdown (cancelled, then the episode ended) it just waits.
 */
export default function UpNext({ next, counting, onCancel }: { next: PlayerNext; counting: boolean; onCancel?: () => void }) {
  const [left, setLeft] = useState(SECONDS)

  useEffect(() => {
    if (!counting) return
    if (left <= 0) {
      next.play()
      return
    }
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [counting, left])

  return (
    <div role="region" aria-label="Up next" className="absolute right-4 bottom-44 z-20 flex w-[26rem] max-w-[calc(100%-2rem)] sm:right-8 sm:max-w-[calc(100%-4rem)] gap-4 rounded-xl bg-surface/95 p-4 shadow-2xl">
      <div className="relative aspect-video w-36 flex-none overflow-hidden rounded-md bg-surface-raised">
        {next.poster && <ServerImg server={next.server} src={next.poster} width={144} alt="" className="size-full object-cover" />}
        {counting && (
          <span className="absolute inset-0 grid place-items-center bg-black/50 text-3xl font-semibold tabular-nums" aria-live="polite" aria-label={`Plays in ${left} seconds`}>
            {left}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Up next · {next.label}</p>
          <p className="truncate font-medium">{next.title}</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" autoFocus onClick={next.play}>
            Play now
          </Button>
          {onCancel && (
            <Button size="sm" variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
