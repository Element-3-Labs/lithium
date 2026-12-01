import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { ListMusic, Play, Repeat, Repeat1, Shuffle, SkipForward, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import MediaPlayer from '@/components/MediaPlayer'
import QueuePanel from '@/components/QueuePanel'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import { closePlayer, current, ended, type Entry, entryLine, entryPoster, queuePanel, nextIndex, playerToggle, previousIndex, queue, type Repeat as RepeatMode, resume, setPaused, setRepeat, shuffleQueue, step, stop, unshuffleQueue } from '@/lib/queue'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

const REPEAT_NEXT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' }
const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat: off', all: 'Repeat: the whole queue', one: 'Repeat: this one' }

/** Repeat, shuffle and the queue panel: in the music bar, the video controls and the put-away bar. */
export function QueueButtons() {
  const state = queue.use()
  if (!state) return null
  const RepeatIcon = state.repeat === 'one' ? Repeat1 : Repeat
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={state.original ? 'Unshuffle the queue' : 'Shuffle the queue'}
        aria-pressed={!!state.original}
        className={cn(state.original && 'text-primary')}
        onClick={() => (state.original ? unshuffleQueue() : shuffleQueue())}
      >
        <Shuffle className="size-5" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={REPEAT_LABEL[state.repeat]} aria-pressed={state.repeat !== 'off'} className={cn(state.repeat !== 'off' && 'text-primary')} onClick={() => setRepeat(REPEAT_NEXT[state.repeat])}>
        <RepeatIcon className="size-5" />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Queue (Q)" aria-haspopup="dialog" onClick={() => queuePanel.set(true)}>
        <ListMusic className="size-5" />
      </Button>
    </>
  )
}

/** Plays the queue's current entry: a track in the bar along the bottom, a video full screen. */
export default function QueuePlayer() {
  const state = queue.use()
  const entry = current(state)
  const [detail, setDetail] = useState<Schemas['ItemDetail'] | null>(null)

  useEffect(() => {
    // Q opens the queue, unless typing.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.key.toLowerCase() !== 'q' || event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [contenteditable]')) return
      if (!queue.get()) return
      event.preventDefault()
      queuePanel.set(true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    setDetail(null)
    // The previous entry's player is going: its play/pause no longer applies.
    playerToggle.current = null
    if (!entry || state?.closed) return
    let live = true
    unwrap(api(entry.server).GET('/api/v1/items/{id}', { params: { path: { id: entry.item.id } } }))
      .then((found) => {
        if (!live) return
        if (found.files[0]) return setDetail(found)
        toast.error(`${found.title} has no file to play.`)
        if (!step(1)) closePlayer()
      })
      .catch((e: Error) => live && toast.error(e.message))
    return () => {
      live = false
    }
  }, [entry?.key, entry?.server, entry?.item.id, state?.closed])

  if (!state || !entry) return null
  const panel = <QueuePanel />
  if (state.closed) return <><PutAway entry={entry} canNext={nextIndex(state) != null} />{panel}</>
  if (!detail) return panel
  const next = nextIndex(state)
  const following = next == null ? undefined : state.items[next]
  return (
    <>
      <MediaPlayer
        key={`${entry.key}-${state.round ?? 0}`}
        item={detail}
        fileId={detail.files[0]!.id}
        server={entry.server}
        meta={{ title: detail.title, subtitle: entryLine(entry), poster: entryPoster(entry) }}
        next={following && { label: 'Next', title: following.item.title, server: following.server, play: () => step(1) }}
        previous={previousIndex(state) == null ? undefined : () => step(-1)}
        onEnded={ended}
        onPausedChange={setPaused}
        toggleRef={playerToggle}
        actions={<QueueButtons />}
        onClose={() => {
          playerToggle.current = null
          // Music stops with its bar; a closed video leaves the queue to come back to.
          if (detail.kind === 'track') stop()
          else closePlayer()
        }}
      />
      {panel}
    </>
  )
}

/** The queue, put away (a closed video, or restored after a restart): what's current, ready to go on. */
function PutAway({ entry, canNext }: { entry: Entry; canNext: boolean }) {
  const poster = entryPoster(entry)
  return (
    <div role="region" aria-label={`Queue: ${entry.item.title}`} className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur lg:left-[14.5rem]">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">
          {poster && <ServerImg server={entry.server} src={`${poster}&width=160`} alt="" className="size-full object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{entry.item.title}</span>
          {entryLine(entry) && <span className="block truncate text-sm text-muted-foreground">{entryLine(entry)}</span>}
        </span>
        <Button size="icon" className="size-11 rounded-full" aria-label={`Play ${entry.item.title}`} onClick={resume}>
          <Play className="size-5 fill-current" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next" disabled={!canNext} onClick={() => step(1)}>
          <SkipForward className="size-5 fill-current" />
        </Button>
        <QueueButtons />
        <Button variant="ghost" size="icon" aria-label="Clear the queue" onClick={stop}>
          <X className="size-5" />
        </Button>
      </div>
    </div>
  )
}
