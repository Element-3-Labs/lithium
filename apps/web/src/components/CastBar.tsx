import { formatDuration } from '@lithium/core'
import { Cast, ListMusic, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { type CSSProperties, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type CastControl, casting, control, livePosition, SILENT_AFTER, stopCasting } from '@/lib/cast'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'
import { queue } from '@/lib/queue'
import { cn } from '@/lib/utils'
import { dockedBar, stackedBar } from '@/lib/floatingUi'

const send = (command: CastControl) => void control(command).catch((e: Error) => toast.error(e.message))

/** The remote for what this device cast to another screen: it follows the screen's reports. */
export default function CastBar() {
  const now = casting.use()
  const music = !!queue.use()
  const [clock, setClock] = useState(() => Date.now())
  const [showQueue, setShowQueue] = useState(false)
  useEffect(() => {
    if (!now) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [!!now])
  if (!now) return null

  const { state, receiver, item, server, queue: tracks } = now
  const entry = tracks?.entries[tracks.index]
  const silent = now.driver.reports && clock - now.heard > SILENT_AFTER
  const position = state ? livePosition(state, now.heard, clock) : 0
  const duration = state?.duration ?? 0
  const paused = state?.paused ?? true
  const audioTracks = state?.audio_tracks ?? []
  const subtitleTracks = state?.subtitle_tracks ?? []
  const status = silent ? `${receiver.name} isn’t answering.` : state ? `On ${receiver.name}` : `Starting on ${receiver.name}…`

  return (
    <div role="region" aria-label={`Playing on ${receiver.name}: ${item.title}`} className={cn(dockedBar, music && stackedBar)}>
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          <span className={cn('h-12 flex-none overflow-hidden rounded-md bg-surface-raised', entry ? 'w-12' : 'w-9')}>
            {item.poster_url && <ServerImg server={server} src={item.poster_url} width={48} alt="" className="size-full object-cover" />}
          </span>
          <span className="min-w-0">
            {entry ? (
              <span className="block truncate">
                <Name server={server} id={entry.albumId} className="font-medium">
                  {item.title}
                </Name>
                {entry.artist && (
                  <span className="text-sm text-muted-foreground">
                    {' · '}
                    <Name server={server} id={entry.artistId}>
                      {entry.artist}
                    </Name>
                  </span>
                )}
              </span>
            ) : (
              <span className="block truncate font-medium">{item.title}</span>
            )}
            <span className={cn('flex items-center gap-1.5 truncate text-sm', silent ? 'text-destructive' : 'text-muted-foreground')} role="status">
              <Cast className="size-3.5 flex-none" aria-hidden /> {status}
            </span>
          </span>
        </div>
        <div className="flex flex-none items-center gap-1">
          {tracks && (
            <Button variant="ghost" size="icon" aria-label="Previous track" disabled={silent} onClick={() => send({ action: 'previous' })}>
              <SkipBack className="size-5" />
            </Button>
          )}
          <Button size="icon" className="size-11 flex-none rounded-full" aria-label={paused ? 'Play' : 'Pause'} disabled={!state || silent} onClick={() => send({ action: paused ? 'play' : 'pause' })}>
            {paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
          </Button>
          {tracks && (
            <Button variant="ghost" size="icon" aria-label="Next track" disabled={silent || tracks.index >= tracks.entries.length - 1} onClick={() => send({ action: 'next' })}>
              <SkipForward className="size-5" />
            </Button>
          )}
        </div>
        <div className="hidden min-w-0 flex-1 items-center gap-3 text-sm text-muted-foreground tabular-nums sm:flex">
          <span>{formatDuration(position)}</span>
          <div className="min-w-0 flex-1">
            <Scrubber position={position} duration={duration} buffered={[]} onSeek={(seconds) => send({ action: 'seek', value: Math.max(0, seconds) })} />
          </div>
          <span>{formatDuration(duration)}</span>
        </div>
        <div className="ml-auto flex flex-none items-center gap-2">
          {state && audioTracks.length > 1 && (
            <Choice aria-label="Audio" className="min-w-36" value={String(state.audio_stream ?? '')} options={audioTracks.map((t) => ({ value: String(t.index), label: t.title ?? t.name }))} onChange={(v) => send({ action: 'audio', value: Number(v) })} />
          )}
          {state && subtitleTracks.length > 0 && (
            <Choice
              aria-label="Subtitles"
              className="min-w-36"
              value={String(state.subtitle_stream ?? '')}
              options={[{ value: '', label: 'No subtitles' }, ...subtitleTracks.map((t) => ({ value: String(t.index), label: t.title ?? t.language ?? `Track ${t.index}` }))]}
              onChange={(v) => send({ action: 'subtitle', value: v === '' ? null : Number(v) })}
            />
          )}
          {state && (
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={state.volume}
              aria-label="Volume"
              aria-keyshortcuts="Enter"
              aria-description="Press OK to change"
              aria-valuetext={`${Math.round(state.volume * 100)}%`}
              className="player-range player-volume hidden w-24 lg:block"
              style={{ '--fill': `${state.volume * 100}%` } as CSSProperties}
              onChange={(event) => send({ action: 'volume', value: Number(event.target.value) })}
            />
          )}
          {tracks && (
            <Button variant="ghost" size="icon" aria-label="Queue" aria-haspopup="dialog" onClick={() => setShowQueue(true)}>
              <ListMusic className="size-5" />
            </Button>
          )}
          <Button variant={silent ? 'secondary' : 'ghost'} size={silent ? 'default' : 'icon'} aria-label={`Stop playing on ${receiver.name}`} onClick={() => void stopCasting()}>
            <X className="size-5" />
            {silent && 'Stop'}
          </Button>
        </div>
      </div>
      {tracks && (
        <Dialog open={showQueue} onOpenChange={setShowQueue}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Queue on {receiver.name}</DialogTitle>
              <DialogDescription>Pick a track to play it there.</DialogDescription>
            </DialogHeader>
            <ol className="-mx-2 flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto px-2">
              {tracks.entries.map((e, n) => (
                <li key={`${e.key}-${n}`}>
                  <Button
                    variant="ghost"
                    className={cn('h-auto w-full justify-start gap-3 px-3 py-2 text-left', n === tracks.index && 'text-primary')}
                    aria-current={n === tracks.index ? 'true' : undefined}
                    autoFocus={n === tracks.index}
                    onClick={() => {
                      setShowQueue(false)
                      if (n !== tracks.index) send({ action: 'jump', value: n })
                    }}
                  >
                    <span className="w-6 flex-none text-right text-sm text-muted-foreground tabular-nums">{n + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{e.item.title}</span>
                      {e.artist && <span className="block truncate text-sm text-muted-foreground">{e.artist}</span>}
                    </span>
                  </Button>
                </li>
              ))}
            </ol>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/** A name that links to its page when its id is known. */
function Name({ server, id, className, children }: { server: string; id?: number | null; className?: string; children: string }) {
  if (id == null) return <span className={className}>{children}</span>
  return (
    <Link to={`/title/s-${server}-${id}`} className={cn('rounded-sm hover:underline', className)}>
      {children}
    </Link>
  )
}
