import { LoaderCircle, Play } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { ItemContextMenu } from '@/components/ItemMenu'
import { EntryFace, placesOf } from '@/components/QueueEntry'
import { LIGHT_ROW, useProgressive } from '@/hooks/useProgressive'
import { useNav } from '@/lib/nav'
import { leaveNowPlaying } from '@/lib/nowPlaying'
import { type Entry, entryLine } from '@/lib/queue'
import { cn } from '@/lib/utils'

/**
 * The queue in the cover's square: the playing song large, the one before it above, the next ones
 * under it. A song pressed plays, the ones before it kept; the playing one pauses. The list slides
 * to each new song, and otherwise stays where it was scrolled.
 */
export default function QueueCover({ items, index, paused, loading, onToggle, onPlay }: { items: Entry[]; index: number; paused: boolean; loading?: boolean; onToggle: () => void; /** Resolves once the song plays, or couldn't (which it says itself). */ onPlay: (index: number) => void | Promise<void> }) {
  const list = useRef<HTMLOListElement>(null)
  const navigate = useNav()
  const { shown, sentinel } = useProgressive(items.length, { minimum: index + 50, root: list })
  /** The song asked of another app, until it answers. */
  const [asked, setAsked] = useState<string | null>(null)
  const playing = items[index]?.key
  const opened = useRef(false)
  useLayoutEffect(() => {
    const box = list.current
    const row = box?.querySelector<HTMLElement>('[data-now]')
    if (!box || !row) return
    const above = row.previousElementSibling as HTMLElement | null
    const still = !opened.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    opened.current = true
    box.scrollTo({ top: (above ?? row).offsetTop, behavior: still ? 'instant' : 'smooth' })
  }, [playing, index])
  // In place of the player's history entry, as its own links: Back from there returns to the page under it.
  const open = (to: string) => {
    leaveNowPlaying()
    navigate(to, { replace: true })
  }
  const press = async (entry: Entry, at: number) => {
    if (at === index) return onToggle()
    const answer = onPlay(at)
    if (!answer) return
    setAsked(entry.key)
    await answer
    setAsked((was) => (was === entry.key ? null : was))
  }
  return (
    <ol ref={list} aria-label="Queue" data-queue-cover className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {items.slice(0, shown).map((entry, at) => {
        const now = at === index
        const busy = asked === entry.key || (now && loading)
        return (
          <li key={entry.key} data-now={now || undefined} className={cn('flex-none', now ? 'h-24' : ['h-16', LIGHT_ROW], at < index && 'opacity-60')}>
            <ItemContextMenu actions={placesOf(entry, open)}>
              <button
                type="button"
                aria-current={now || undefined}
                aria-busy={busy || undefined}
                aria-label={`${now && !paused ? 'Pause' : 'Play'} ${entry.item.title}${entryLine(entry) ? `, ${entryLine(entry)}` : ''}`}
                onClick={() => void press(entry, at)}
                className={cn('flex size-full cursor-pointer items-center gap-3 rounded-lg px-2 text-left transition-colors outline-none hover:bg-surface-raised focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-solid focus-visible:outline-[var(--ring)]', now && 'bg-surface-raised')}
              >
                <EntryFace entry={entry} now={now} large={now} over={busy ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : now && paused && <Play className="size-6 fill-current" aria-hidden />} />
              </button>
            </ItemContextMenu>
          </li>
        )
      })}
      {shown < items.length && <li ref={sentinel} aria-hidden className="h-px flex-none" />}
      {index === items.length - 1 && <li className="px-2 py-4 text-sm text-muted-foreground">Nothing after this one.</li>}
    </ol>
  )
}
