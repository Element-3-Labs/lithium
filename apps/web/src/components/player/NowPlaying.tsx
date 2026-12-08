import { formatDuration } from '@lithium/core'
import { ChevronDown, Info, MicVocal, Moon, Music, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Fragment, type ReactNode, useEffect, useState } from 'react'
import { type MusicBarProps, Volume } from '@/components/player/MusicBar'
import LyricsPanel, { lyricsNote, useLyrics } from '@/components/player/LyricsPanel'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSwipe } from '@/hooks/useSwipe'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'
import { closeNowPlaying, leaveNowPlaying, nowPlaying } from '@/lib/nowPlaying'
import { queuePanel } from '@/lib/queue'
import { sleepIn, sleepLabel, sleepTimer } from '@/lib/sleepTimer'
import { cn } from '@/lib/utils'

/** Which control had focus when the player was redrawn for the next song, to keep it there. */
let lastFocus: string | undefined
/** The panel open under the controls, kept for the next song. */
let lastPanel: 'details' | 'lyrics' | null = null

/**
 * The playing song full screen (Plexamp-style): its cover large, its names, the timeline and every
 * control, over its album's colours. Opened from the music bar; Escape, Back, a swipe down or the
 * chevron put it away. A swipe on the cover skips, a swipe up opens the queue.
 */
export default function NowPlaying(props: MusicBarProps & { /** The song's facts (format, genres, equalizer). */ details?: ReactNode; /** The library song, for its lyrics. */ itemId?: number }) {
  const open = nowPlaying.use()
  const [panel, setPanelHere] = useState(lastPanel)
  const setPanel = (next: typeof panel) => setPanelHere((lastPanel = next))
  const toggle = (which: NonNullable<typeof panel>) => setPanel(panel === which ? null : which)
  // Asked for only while the player shows; downloaded (LRCLIB) only while the Lyrics panel is open.
  const { lyrics, status: lyricsStatus } = useLyrics(props.server, open ? props.itemId : undefined, panel === 'lyrics')
  // Already open when drawn: the next song, not an opening, so it doesn't slide in again.
  const [reopened] = useState(open)
  const { title, poster, server, paused, position, duration } = props
  const swipe = useSwipe({ left: props.onNext, right: props.onPrevious, down: closeNowPlaying, up: () => queuePanel.set(true) })
  // A new song redraws the player: the control that had focus keeps it.
  useEffect(() => () => void (lastFocus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-np]')?.dataset.np), [])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(value) => !value && closeNowPlaying()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn('fixed inset-0 z-50 overflow-y-auto bg-background text-foreground outline-none [--sheet-from:translateY(100%)] motion-safe:data-[state=closed]:animate-[sheet-out_300ms_cubic-bezier(0.32,0.72,0,1)]', !reopened && 'motion-safe:data-[state=open]:animate-[sheet-in_500ms_cubic-bezier(0.32,0.72,0,1)]')}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            const target = event.currentTarget as HTMLElement
            ;(target.querySelector<HTMLElement>(`[data-np="${lastFocus}"]:not(:disabled)`) ?? target.querySelector<HTMLElement>('[data-np="play"]'))?.focus()
            lastFocus = undefined
          }}
        >
          {/* The cover, blurred, behind everything: the album's colours carry the rest. */}
          {poster && <ServerImg server={server} src={poster} width={96} alt="" aria-hidden className="pointer-events-none fixed inset-0 size-full scale-125 object-cover opacity-35 blur-3xl" />}
          <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-8 mac-app:pt-10">
            {/* In the Mac app the window buttons sit above this row; the row drags the window. */}
            <div data-tauri-drag-region className="flex items-center justify-between gap-2">
              <Button variant="ghost" size="icon" aria-label="Close the player" title="Close the player (the music goes on)" data-np="close" onClick={closeNowPlaying}>
                <ChevronDown className="size-6" />
              </Button>
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Now playing</span>
              <Button variant="ghost" size="sm" aria-label={props.closeLabel} title={props.closeLabel} data-np="stop" onClick={() => (closeNowPlaying(), props.onClose())}>
                <Square className="size-3.5 fill-current" aria-hidden /> Stop
              </Button>
            </div>
            <div className="grid flex-1 content-center items-center gap-6 py-6 md:grid-cols-2 md:gap-12">
              <div {...swipe} className="relative mx-auto grid aspect-square w-full max-w-[min(100%,28rem,48dvh)] touch-none place-items-center overflow-hidden rounded-xl bg-surface-raised shadow-2xl md:max-w-[min(100%,36rem,72dvh)]">
                <Music className="size-16 text-muted-foreground" aria-hidden="true" />
                {poster && <ServerImg server={server} src={poster} width={640} alt="" className="absolute inset-0 size-full object-cover" />}
              </div>
              <div className="flex min-w-0 flex-col gap-5">
                <div className="min-w-0">
                  <DialogPrimitive.Title className="text-2xl font-semibold text-balance sm:text-3xl">{title}</DialogPrimitive.Title>
                  {props.links?.length ? (
                    <p className="mt-1 text-lg text-muted-foreground">
                      {props.links.map((part, index) => (
                        <Fragment key={part.to}>
                          {index > 0 && ' · '}
                          {/* In place of the player's history entry: Back from there returns to the page under it. */}
                          <Link to={part.to} replace onClick={leaveNowPlaying} className="rounded-sm hover:text-foreground hover:underline">
                            {part.name}
                          </Link>
                        </Fragment>
                      ))}
                    </p>
                  ) : (
                    props.subtitle && <p className="mt-1 text-lg text-muted-foreground">{props.subtitle}</p>
                  )}
                </div>
                {props.error ? (
                  <p className="flex flex-wrap items-center gap-3 text-sm" role="alert">
                    {props.error}
                  </p>
                ) : (
                  // Taller than it looks, for fingers.
                  <div className="flex flex-col gap-1 py-2 text-sm text-muted-foreground tabular-nums">
                    <Scrubber position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} />
                    <div className="flex justify-between">
                      <span>{formatDuration(position)}</span>
                      <span>{formatDuration(duration)}</span>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-center gap-4 md:justify-start">
                  <Button variant="ghost" size="icon" className="size-12" aria-label="Previous track" data-np="previous" disabled={!props.onPrevious} onClick={props.onPrevious}>
                    <SkipBack className="size-6 fill-current" />
                  </Button>
                  <Button size="icon" className="size-16 rounded-full" aria-label={paused ? `Play ${title}` : `Pause ${title}`} data-np="play" onClick={props.onToggle} disabled={!!props.error}>
                    {props.loading && !props.error ? (
                      <span className="size-6 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
                    ) : paused ? (
                      <Play className="size-7 fill-current" />
                    ) : (
                      <Pause className="size-7 fill-current" />
                    )}
                  </Button>
                  <Button variant="ghost" size="icon" className="size-12" aria-label="Next track" data-np="next" disabled={!props.onNext} onClick={props.onNext}>
                    <SkipForward className="size-6 fill-current" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1 md:justify-start">
                  {props.actions}
                  <SleepMenu />
                  {props.itemId != null && (
                    <Button variant="ghost" size="icon" aria-label="Lyrics" aria-expanded={panel === 'lyrics'} data-np="lyrics" className={cn(panel === 'lyrics' && 'text-primary')} onClick={() => toggle('lyrics')}>
                      <MicVocal className="size-5" />
                    </Button>
                  )}
                  {props.details && (
                    <Button variant="ghost" size="icon" aria-label="About this song" aria-expanded={panel === 'details'} data-np="details" className={cn(panel === 'details' && 'text-primary')} onClick={() => toggle('details')}>
                      <Info className="size-5" />
                    </Button>
                  )}
                  <span className="hidden items-center gap-1 md:ml-auto md:flex">
                    <Volume {...props} />
                  </span>
                </div>
                {panel === 'details' && props.details && (
                  <div ref={reveal} className="scroll-mb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3 rounded-xl bg-surface/70 p-4 text-sm backdrop-blur">
                    {props.details}
                  </div>
                )}
                {panel === 'lyrics' && props.itemId != null && (
                  <div ref={reveal} className="scroll-mb-[calc(1.5rem+env(safe-area-inset-bottom))] rounded-xl bg-surface/70 p-3 backdrop-blur">
                    {lyrics ? (
                      <LyricsPanel lyrics={lyrics} position={position} onSeek={props.onSeek} />
                    ) : (
                      <p role="status" className="px-2 py-1.5 text-muted-foreground">
                        {lyricsNote(lyricsStatus)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** Brings the details into view as they open, clear of the screen's bottom edge (their scroll margin; stable, so not again on every render). */
const reveal = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })

const MINUTES = [15, 30, 45, 60]

/** The sleep timer: stop in a while (fading out), or after this song or album. Says what's left. */
function SleepMenu() {
  const sleep = sleepTimer.use()
  // The minutes left, kept current while a timed stop waits.
  const [, tick] = useState(0)
  useEffect(() => {
    if (!sleep || !('at' in sleep)) return
    const timer = setInterval(() => tick((n) => n + 1), 10_000)
    return () => clearInterval(timer)
  }, [sleep])
  const label = sleepLabel(sleep)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={sleep ? 'sm' : 'icon'} aria-label={sleep ? `Sleep timer: ${label}` : label} data-np="sleep" className={cn(sleep && 'text-primary')}>
          <Moon className="size-5" />
          {sleep && <span>{label}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="z-[60]">
        {MINUTES.map((minutes) => (
          <DropdownMenuItem key={minutes} onSelect={() => sleepTimer.set(sleepIn(minutes))}>
            In {minutes} minutes
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => sleepTimer.set({ end: 'song' })}>At the end of this song</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => sleepTimer.set({ end: 'album' })}>At the end of this album</DropdownMenuItem>
        {sleep && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => sleepTimer.set(null)}>Turn off</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
