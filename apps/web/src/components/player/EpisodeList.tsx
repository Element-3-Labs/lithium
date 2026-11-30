import { Check } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ServerImg } from '@/lib/image'
import { cn } from '@/lib/utils'
import type { PlayerEpisodes } from './types'

/** The season's episodes beside the picture; the one playing is marked and focused. */
export default function EpisodeList({
  open,
  onOpenChange,
  episodes,
  onCloseAutoFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  episodes: PlayerEpisodes
  onCloseAutoFocus: (event: Event) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-md" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="p-6 pb-3">
          <SheetTitle className="text-xl">Episodes</SheetTitle>
          <SheetDescription className="sr-only">Choose an episode to play</SheetDescription>
        </SheetHeader>
        <ol className="flex flex-col gap-1 px-3 pb-8">
          {episodes.items.map((episode) => {
            const current = episode.ref === episodes.current
            return (
              <li key={episode.ref}>
                <button
                  type="button"
                  autoFocus={current}
                  aria-current={current || undefined}
                  className={cn('flex w-full items-center gap-4 rounded-lg p-3 text-left transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised', current && 'bg-surface-raised ring-1 ring-primary/60')}
                  onClick={() => episodes.onPlay(episode.ref)}
                >
                  <span className="relative aspect-video w-28 flex-none overflow-hidden rounded-md bg-surface">
                    {episode.poster && <ServerImg server={episode.server} src={`${episode.poster}&width=320`} alt="" className="size-full object-cover" />}
                    {episode.progress > 0 && !episode.watched && (
                      <span className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                        <span className="block h-full bg-primary" style={{ width: `${Math.min(1, episode.progress) * 100}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-xs font-medium', current ? 'text-primary' : 'text-muted-foreground')}>{current ? `${episode.label} · Playing` : episode.label}</span>
                    <span className="block truncate font-medium">{episode.title}</span>
                  </span>
                  {episode.watched && <Check className="size-5 flex-none text-primary" aria-label="Watched" />}
                </button>
              </li>
            )
          })}
        </ol>
      </SheetContent>
    </Sheet>
  )
}
