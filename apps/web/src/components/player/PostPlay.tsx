import { ArrowLeft, Check, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import type { PlayerNext } from './types'
import { SECONDS } from './UpNext'
import { useCountdown } from './useCountdown'

/**
 * After an episode: the one just watched, and the next one focused, one click (or OK) away.
 * At the natural end it counts down and plays it; any key or touch stops the count.
 */
export default function PostPlay({ finished, next, counting, onClose }: { finished: { title: string; subtitle?: string; poster?: string | null; server?: string }; next: PlayerNext; counting: boolean; onClose: () => void }) {
  const [stopped, setStopped] = useState(false)
  const runs = counting && !stopped
  const left = useCountdown(SECONDS, runs, next.play)
  useEffect(() => {
    if (!runs) return
    const stop = () => setStopped(true)
    window.addEventListener('keydown', stop, true)
    window.addEventListener('pointerdown', stop, true)
    return () => {
      window.removeEventListener('keydown', stop, true)
      window.removeEventListener('pointerdown', stop, true)
    }
  }, [runs])

  return (
    <div role="region" aria-label="Episode finished" className="absolute inset-0 z-30 flex flex-col bg-background px-6 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-10 sm:px-12">
      <div>
        <Button variant="ghost" size="lg" onClick={onClose}>
          <ArrowLeft className="size-5" /> Back
        </Button>
      </div>
      <div className="m-auto grid w-full max-w-5xl items-end gap-8 sm:grid-cols-[2fr_3fr] sm:gap-12">
        <figure className="hidden min-w-0 sm:block">
          <div className="relative aspect-video overflow-hidden rounded-lg bg-surface-raised opacity-60">
            {finished.poster && <ServerImg server={finished.server} src={finished.poster} width={480} alt="" className="size-full object-cover" />}
            <span className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/70 text-white" aria-hidden>
              <Check className="size-4" />
            </span>
          </div>
          <figcaption className="mt-3 min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Watched</p>
            <p className="truncate text-muted-foreground">{finished.subtitle ?? finished.title}</p>
          </figcaption>
        </figure>
        <div className="min-w-0">
          <button
            type="button"
            autoFocus
            data-arrival
            aria-label={`Play ${next.label} · ${next.title}`}
            onClick={next.play}
            className="group relative block aspect-video w-full overflow-hidden rounded-lg bg-surface-raised outline-none focus:ring-4 focus:ring-ring focus:ring-offset-4 focus:ring-offset-background"
          >
            {next.poster && <ServerImg server={next.server} src={next.poster} width={720} alt="" className="size-full object-cover" />}
            <span className="absolute inset-0 grid place-items-center bg-black/30 transition-colors group-hover:bg-black/15 group-focus:bg-black/15">
              <span className="grid size-16 place-items-center rounded-full bg-white text-black shadow-xl transition-transform group-hover:scale-105 group-focus:scale-110 motion-reduce:transition-none">
                <Play className="ml-1 size-7 fill-current" />
              </span>
            </span>
            {runs && (
              <span className="absolute right-3 bottom-3 rounded-full bg-black/75 px-3 py-1 text-sm font-medium text-white tabular-nums" aria-live="polite">
                Plays in {left} s
              </span>
            )}
          </button>
          <p className="mt-3 text-xs font-medium text-muted-foreground">Up next · {next.label}</p>
          <p className="truncate text-lg font-medium">{next.title}</p>
        </div>
      </div>
    </div>
  )
}
