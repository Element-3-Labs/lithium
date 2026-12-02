import { formatDuration } from '@lithium/core'
import { Cast, Pause, Play, X } from 'lucide-react'
import { type CSSProperties, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { type CastControl, casting, control, livePosition, SILENT_AFTER, stopCasting } from '@/lib/cast'
import { ServerImg } from '@/lib/image'
import { queue } from '@/lib/queue'
import { cn } from '@/lib/utils'

const send = (command: CastControl) => void control(command).catch((e: Error) => toast.error(e.message))

/** The remote for what this device cast to another screen: it follows the screen's reports. */
export default function CastBar() {
  const now = casting.use()
  const music = !!queue.use()
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (!now) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [!!now])
  if (!now) return null

  const { state, receiver, item, server } = now
  const silent = now.driver.reports && clock - now.heard > SILENT_AFTER
  const position = state ? livePosition(state, now.heard, clock) : 0
  const duration = state?.duration ?? 0
  const paused = state?.paused ?? true
  const audioTracks = state?.audio_tracks ?? []
  const subtitleTracks = state?.subtitle_tracks ?? []
  const status = silent ? `${receiver.name} isn’t answering.` : state ? `On ${receiver.name}` : `Starting on ${receiver.name}…`

  return (
    <div role="region" aria-label={`Playing on ${receiver.name}: ${item.title}`} className={cn('fixed inset-x-0 z-40 border-t border-border bg-surface/95 backdrop-blur lg:left-[14.5rem]', music ? 'bottom-[4.5rem]' : 'bottom-0')}>
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          <span className="h-12 w-9 flex-none overflow-hidden rounded-md bg-surface-raised">
            {item.poster_url && <ServerImg server={server} src={`${item.poster_url}&width=160`} alt="" className="size-full object-cover" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{item.title}</span>
            <span className={cn('flex items-center gap-1.5 truncate text-sm', silent ? 'text-destructive' : 'text-muted-foreground')} role="status">
              <Cast className="size-3.5 flex-none" aria-hidden /> {status}
            </span>
          </span>
        </div>
        <Button size="icon" className="size-11 flex-none rounded-full" aria-label={paused ? 'Play' : 'Pause'} disabled={!state || silent} onClick={() => send({ action: paused ? 'play' : 'pause' })}>
          {paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
        </Button>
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
          <Button variant={silent ? 'secondary' : 'ghost'} size={silent ? 'default' : 'icon'} aria-label={`Stop playing on ${receiver.name}`} onClick={() => void stopCasting()}>
            <X className="size-5" />
            {silent && 'Stop'}
          </Button>
        </div>
      </div>
    </div>
  )
}
