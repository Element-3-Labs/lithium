import { createMembrane, formatDuration, SLEEP_MINUTES } from '@lithium/core'
import { useTrackpadSwipe } from '@/hooks/useTrackpad'
import { AudioLines, ChevronDown, Info, MicVocal, Moon, Music, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Fragment, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { type MusicBarProps, Volume } from '@/components/player/MusicBar'
import LyricsPanel, { lyricsNote, useLyrics } from '@/components/player/LyricsPanel'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { type Art, type CoverChange, coverSlid, useCoverChange } from '@/hooks/useCoverChange'
import { goesThrough, LOCK, resist, settle } from '@/hooks/useSwipe'
import { ServerImg } from '@/lib/image'
import { createLongPress, swallowHeldKey } from '@/lib/longPress'
import { canHearBass, hearBass, membrane, setMembrane } from '@/lib/membrane'
import { Link } from '@/lib/nav'
import { closeNowPlaying, leaveNowPlaying, nowPlaying, openedAt } from '@/lib/nowPlaying'
import { type Entry, entryPoster, nextIndex, previousIndex, queue, queuePanel } from '@/lib/queue'
import { controlling } from '@/lib/controlling'
import { sleepIn, sleepLabel, sleepTimer } from '@/lib/sleepTimer'
import { cn } from '@/lib/utils'

/** Which control had focus when the player was redrawn for the next song, to keep it there. */
let lastFocus: string | undefined
/** The panel open under the controls, kept for the next song. */
let lastPanel: 'details' | 'lyrics' | null = null

/**
 * The playing song full screen (Plexamp-style): its cover large, its names, the timeline and every
 * control, over its album's colours. Opened from the music bar; Escape, Back, a swipe down, Down held
 * or the chevron put it away. Drags follow the finger: down (from the top row, the cover or the title)
 * closes, sideways on the cover skips, up opens the queue.
 */
export default function NowPlaying(
  props: MusicBarProps & {
    /** The song's facts (format, genres, equalizer). */ details?: ReactNode
    /** The library song, for its lyrics. */ itemId?: number
    /** Another app's queue, while this one controls it: its covers, no sleep timer, and the bar's top line. */ remote?: { items: Entry[]; index: number }
    /** The song's element, for its cover to move with the bass: music played here only. */ audio?: HTMLMediaElement | null
  },
) {
  // Only the player of what plays now: this app's, or the controlled app's (both are drawn).
  const held = !!controlling.use()
  const open = nowPlaying.use() && !!props.remote === held
  const [panel, setPanelHere] = useState(lastPanel)
  const setPanel = (next: typeof panel) => setPanelHere((lastPanel = next))
  const toggle = (which: NonNullable<typeof panel>) => setPanel(panel === which ? null : which)
  // Asked for only while the player shows; downloaded (LRCLIB) only while the Lyrics panel is open.
  const { lyrics, status: lyricsStatus } = useLyrics(props.server, open ? props.itemId : undefined, panel === 'lyrics')
  // Open for a while when drawn: the next song, not an opening, so it doesn't slide in again. Drawn as it
  // opens (a phone opens it with the song it starts), it slides in.
  const [reopened] = useState(() => open && Date.now() - openedAt > 500)
  const { title, poster, server, paused, position, duration } = props
  const sheet = useRef<HTMLDivElement>(null)
  // Two fingers down on a trackpad close it, as a swipe down does (lyrics scrolled down scroll back first).
  useTrackpadSwipe(sheet, { down: closeNowPlaying }, open)
  useHoldDownToClose(open)
  const strip = useRef<HTMLDivElement>(null)
  const drag = useDrag(sheet, strip, props)
  // The covers either side in the queue, slid in by a sideways drag.
  const local = queue.use()
  const q = props.remote ?? local
  const coverAt = (index: number | null) => (q && index != null && q.items[index] ? { server: q.items[index].server, poster: entryPoster(q.items[index]) } : {})
  // The other app says only where it is in its queue: the covers either side are its neighbours.
  const previousAt = props.remote ? props.remote.index - 1 : local && previousIndex(local)
  const nextAt = props.remote ? props.remote.index + 1 : local && nextIndex(local)
  const art = { server, poster, index: (props.remote ?? local)?.index ?? 0 }
  const change = useCoverChange(open, art, props.remote ? undefined : !!local?.back)
  // Dragged there, the new cover is already in the middle.
  const slide = change && !change.slid ? change : null
  // A new song redraws the player: the control that had focus keeps it.
  useEffect(() => () => void (lastFocus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-np]')?.dataset.np), [])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(value) => !value && closeNowPlaying()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={sheet}
          {...drag}
          aria-describedby={undefined}
          className={cn('fixed inset-0 z-50 overflow-x-hidden overflow-y-auto bg-background text-foreground outline-none [--sheet-from:translateY(100%)] motion-safe:data-[state=closed]:animate-[sheet-out_300ms_cubic-bezier(0.32,0.72,0,1)]',
            props.remote && 'border-t-2 border-t-primary', !reopened && 'motion-safe:data-[state=open]:animate-[sheet-in_500ms_cubic-bezier(0.32,0.72,0,1)]')}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            const target = event.currentTarget as HTMLElement
            ;(target.querySelector<HTMLElement>(`[data-np="${lastFocus}"]:not(:disabled)`) ?? target.querySelector<HTMLElement>('[data-np="play"]'))?.focus()
            lastFocus = undefined
          }}
        >
          {/* The cover, blurred, behind everything: the album's colours carry the rest. */}
          <Backdrop key={`${server} ${poster}`} art={art} change={change} />
          <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-[max(1.25rem,env(safe-area-inset-left),env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-[max(2rem,env(safe-area-inset-left),env(safe-area-inset-right))] mac-app:pt-10 short:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {/* In the Mac app the window buttons sit above this row; the row drags the window. */}
            <div data-tauri-drag-region data-drag className="flex touch-none items-center justify-between gap-2">
              <Button variant="ghost" size="icon" aria-label="Close the player" title="Close the player (the music goes on)" data-np="close" onClick={closeNowPlaying}>
                <ChevronDown className="size-6" />
              </Button>
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Now playing</span>
              <Button variant="ghost" size="sm" aria-label={props.closeLabel} title={props.closeLabel} data-np="stop" onClick={() => (closeNowPlaying(), props.onClose())}>
                <Square className="size-3.5 fill-current" aria-hidden /> Stop
              </Button>
            </div>
            <div className="grid flex-1 content-center items-center gap-6 py-6 md:grid-cols-2 md:gap-12 short:grid-cols-2 short:py-3">
              {panel === 'lyrics' && props.itemId != null ? (
                // The lyrics take the cover's place while open.
                <div className="rounded-xl bg-surface/70 p-3 backdrop-blur">
                  {lyrics ? (
                    <LyricsPanel lyrics={lyrics} position={position} onSeek={props.onSeek} />
                  ) : (
                    // While it looks, as tall as the words will be: the title below doesn't jump up, then down.
                    <p role="status" className={cn('px-2 py-1.5 text-muted-foreground', (lyricsStatus === 'checking' || lyricsStatus === 'missing') && 'h-[min(calc(100vw-4rem),40dvh)] md:h-[50dvh] short:h-[calc(100dvh-8rem)]')}>
                      {lyricsNote(lyricsStatus)}
                    </p>
                  )}
                </div>
              ) : (
                <div data-drag="cover" className="group/cover relative mx-auto aspect-square w-full max-w-[min(100%,28rem,48dvh)] touch-none md:max-w-[min(100%,36rem,72dvh)] short:max-w-[min(100%,calc(100dvh-5.5rem-env(safe-area-inset-bottom)))]">
                  {/* Another app's songs don't draw the player again: a new strip for each, in the middle. */}
                  <div key={props.remote?.index} ref={strip} className="group/strip absolute inset-0">
                    {slide && <Cover {...slide.from} className={cn('cover-out', slide.back ? '[--cover-way:1.25rem]' : '[--cover-way:-1.25rem]')} />}
                    {props.onPrevious && <Cover {...coverAt(previousAt)} className="-translate-x-[calc(100%+2rem)] invisible group-data-sliding/strip:visible" />}
                    {props.audio && canHearBass(props.audio) ? <MembraneCover server={server} poster={poster} audio={props.audio} playing={!paused} className={arriving(slide)} /> : <Cover server={server} poster={poster} className={arriving(slide)} />}
                    {props.onNext && <Cover {...coverAt(nextAt)} className="translate-x-[calc(100%+2rem)] invisible group-data-sliding/strip:visible" />}
                  </div>
                  {props.audio && canHearBass(props.audio) && <MembraneSwitch />}
                </div>
              )}
              <div className="flex min-w-0 flex-col gap-5 short:gap-3">
                <div data-drag className="min-w-0 touch-none">
                  <DialogPrimitive.Title className="text-2xl font-semibold text-balance sm:text-3xl short:text-xl">{title}</DialogPrimitive.Title>
                  {props.links?.length ? (
                    <p className="mt-1 text-lg text-muted-foreground short:text-base">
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
                    props.subtitle && <p className="mt-1 text-lg text-muted-foreground short:text-base">{props.subtitle}</p>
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
                  {/* This app's timer: it would stop nothing on the other one. */}
                  {!props.remote && <SleepMenu />}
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
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** The new cover comes in from the side the other one doesn't leave by: from the left going back, else from the right. */
const arriving = (slide: CoverChange | null) => slide && cn('cover-in', slide.back ? '[--cover-way:-1.25rem]' : '[--cover-way:1.25rem]')

/** The playing cover, blurred, over the whole player; the one before (`from`) stays until it has loaded, then they cross-fade. */
function Backdrop({ art, change }: { art: Art; change: CoverChange | null }) {
  const from = change?.from
  const [ready, setReady] = useState(!art.poster)
  // A picture that doesn't come: the one before goes all the same.
  useEffect(() => {
    const late = setTimeout(() => setReady(true), 1000)
    return () => clearTimeout(late)
  }, [])
  const layer = 'backdrop-layer pointer-events-none transform-gpu object-cover blur-3xl'
  return (
    <>
      {from?.poster && <ServerImg server={from.server} src={from.poster} width={96} alt="" aria-hidden data-backdrop="from" className={cn(layer, ready ? cn('backdrop-out', change?.back ? '[--backdrop-way:6.25rem]' : '[--backdrop-way:-6.25rem]') : 'opacity-35')} />}
      {art.poster && <ServerImg server={art.server} src={art.poster} width={96} alt="" aria-hidden data-backdrop="" onLoad={() => setReady(true)} className={cn(layer, from && !ready ? 'opacity-0' : 'opacity-35', from && ready && cn('backdrop-in', change?.back ? '[--backdrop-way:-6.25rem]' : '[--backdrop-way:6.25rem]'))} />}
    </>
  )
}

/**
 * A cover in the strip the cover drag moves (the playing song's, or the one either side, apart by a
 * gap and shown only while it slides: whole covers go by, not pictures inside a frame).
 */
function Cover({ server, poster, className, ref }: { server?: string; poster?: string | null; className?: string | null; ref?: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={ref} className={cn('absolute inset-0 grid place-items-center overflow-hidden rounded-xl bg-surface-raised shadow-2xl', className)}>
      <Music className="size-16 text-muted-foreground" aria-hidden="true" />
      {poster && <ServerImg server={server} src={poster} width={640} alt="" className="absolute inset-0 size-full object-cover" />}
    </div>
  )
}

/**
 * The playing song's cover, moving like a loudspeaker membrane with its bass while "React to the
 * music" is on (`createMembrane`: a spring, so it punches and settles, never jitters). It eases in
 * and out when turned on or off, paused or played. Frames run only while it moves.
 */
function MembraneCover({ server, poster, audio, playing, className }: { server?: string; poster?: string | null; audio: HTMLMediaElement; playing: boolean; className?: string | null }) {
  const on = membrane.use()
  const cover = useRef<HTMLDivElement>(null)
  const [motion] = useState(createMembrane)
  const hearing = useRef<ReturnType<typeof hearBass>>(null)
  useEffect(() => {
    const element = cover.current
    if (!element) return
    if (on) hearing.current ??= hearBass(audio)
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const scale = motion.step(hearing.current?.level() ?? null, (now - last) / 1000, on && playing)
      last = now
      element.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`
      // At rest, off or paused: no frames until that changes.
      if ((!on || !playing) && Math.abs(scale - 1) < 1e-4) {
        element.style.transform = ''
        if (!on) (hearing.current?.stop(), (hearing.current = null))
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [on, playing, audio, motion])
  // Gone (closed, the lyrics in its place, the next song): the app stops listening.
  useEffect(() => () => (hearing.current?.stop(), void (hearing.current = null)), [])
  return <Cover ref={cover} server={server} poster={poster} className={cn('will-change-transform', className)} />
}

/** "React to the music", at the cover's bottom right: shown on hover or focus (always on a touch screen). */
function MembraneSwitch() {
  const on = membrane.use()
  return (
    <label
      className="absolute right-3 bottom-3 flex cursor-pointer items-center gap-2 rounded-full bg-black/55 py-1.5 pr-1.5 pl-2.5 text-white opacity-0 backdrop-blur transition-opacity duration-200 group-hover/cover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100"
      title="React to the music"
    >
      <AudioLines className="size-4" aria-hidden />
      {/* Over any artwork: a light track and a white thumb read on the dark pill, off as well as on. */}
      <Switch data-np="membrane" aria-label="React to the music" checked={on} onCheckedChange={setMembrane} className="data-[state=unchecked]:bg-white/30! [&_[data-slot=switch-thumb]]:bg-white!" />
    </label>
  )
}

/**
 * Down held (a key, a remote's ▼) puts the player away, as a swipe down does; a short press still
 * moves focus (or scrolls a step). While it's held its repeats are kept back, so focus doesn't run
 * down the controls first; once closed, the rest of the press reaches nothing underneath.
 */
function useHoldDownToClose(open: boolean) {
  useEffect(() => {
    if (!open) return
    const press = createLongPress(() => {
      swallowHeldKey('ArrowDown')
      closeNowPlaying()
    })
    const down = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      // Typing, or the queue open over it: Down is theirs.
      if (queuePanel.get() || (event.target as HTMLElement).closest?.('input:not([type=range]), textarea, select, [contenteditable]')) return
      if (!event.repeat) return press.start()
      event.preventDefault()
      event.stopPropagation()
    }
    const up = (event: KeyboardEvent) => void (event.key === 'ArrowDown' && press.end())
    addEventListener('keydown', down, true)
    addEventListener('keyup', up, true)
    return () => {
      press.cancel()
      removeEventListener('keydown', down, true)
      removeEventListener('keyup', up, true)
    }
  }, [open])
}

/**
 * The player's touch drags, 1:1 with the finger (transforms only, no re-render). A drag starts in a
 * `data-drag` zone (`touch-none`, so the browser doesn't pan) and picks its axis after a few pixels:
 * vertical moves the sheet (down closes, up opens the queue), sideways on the cover moves the strip
 * of covers (skips, resisting where there's no song). A mouse doesn't drag: every gesture has a button.
 */
function useDrag(sheet: RefObject<HTMLElement | null>, strip: RefObject<HTMLElement | null>, props: Pick<MusicBarProps, 'onNext' | 'onPrevious'>) {
  const on = useRef(props)
  on.current = props
  const drag = useRef<{ id: number; x: number; y: number; cover: boolean; axis?: 'x' | 'y'; d: number; v: number; t: number } | null>(null)
  // When a drag last ended: the click that follows it isn't a tap.
  const ended = useRef(0)
  const target = (axis: 'x' | 'y') => (axis === 'x' ? strip : sheet).current
  const neighbour = (d: number) => (d < 0 ? on.current.onNext : on.current.onPrevious)
  return {
    onPointerDown: (event: PointerEvent) => {
      const at = event.target as Element
      const zone = at.closest('[data-drag]')
      if (event.pointerType === 'mouse' || drag.current || !zone || at.closest('input')) return
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, cover: zone.getAttribute('data-drag') === 'cover', d: 0, v: 0, t: event.timeStamp }
    },
    onPointerMove: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      const dx = event.clientX - g.x
      const dy = event.clientY - g.y
      if (!g.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK) return
        g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        // Sideways off the cover: nothing to move.
        if (g.axis === 'x' && !g.cover) return void (drag.current = null)
      }
      const d = g.axis === 'x' ? dx : dy
      // Smoothed, so one late event doesn't make a flick.
      if (event.timeStamp > g.t) g.v = 0.7 * ((d - g.d) / (event.timeStamp - g.t)) + 0.3 * g.v
      g.d = d
      g.t = event.timeStamp
      const element = target(g.axis)
      if (!element) return
      element.style.transition = ''
      // Its own layer while the finger moves it: slid, not drawn again on every move (settle drops it).
      element.style.willChange = 'transform'
      if (g.axis === 'x') element.dataset.sliding = ''
      element.style.transform = g.axis === 'x' ? `translateX(${neighbour(d) ? d : resist(d)}px)` : `translateY(${Math.max(0, d)}px)`
    },
    onPointerUp: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      drag.current = null
      const element = g.axis && target(g.axis)
      if (!g.axis || !element) return
      ended.current = event.timeStamp
      // The finger rested before letting go: no flick.
      const v = event.timeStamp - g.t > 100 ? 0 : g.v
      if (g.axis === 'y') {
        // Left where it is, the sheet slides on from there as it closes.
        if (g.d > 0 && goesThrough(g.d, v, element.clientHeight)) return closeNowPlaying()
        if (g.d < 0 && goesThrough(g.d, v, element.clientHeight)) queuePanel.set(true)
        return settle(element, '')
      }
      const go = neighbour(g.d)
      // The next song draws the player again, its cover in the middle.
      // Skipping, the covers stay shown until the next song's player draws its own.
      if (go && goesThrough(g.d, v, element.clientWidth)) settle(element, `translateX(calc(${g.d < 0 ? '-100% - 2rem' : '100% + 2rem'}))`, () => (coverSlid(), go()))
      else settle(element, '', () => delete element.dataset.sliding)
    },
    onPointerCancel: () => {
      const g = drag.current
      drag.current = null
      const element = g?.axis && target(g.axis)
      if (element) settle(element, '', () => delete element.dataset.sliding)
    },
    onClickCapture: (event: MouseEvent) => {
      if (event.timeStamp - ended.current < 400) (event.preventDefault(), event.stopPropagation())
    },
  }
}

/** Brings the details into view as they open, clear of the screen's bottom edge (their scroll margin; stable, so not again on every render). */
const reveal = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })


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
        {SLEEP_MINUTES.map((minutes) => (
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
