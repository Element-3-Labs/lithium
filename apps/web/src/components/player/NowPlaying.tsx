import { animationHas, createMembrane, driveColors, formatDuration, COVER_ANIMATIONS, type CoverAnimation, hasCover, SLEEP_MINUTES, twoLines, vinylLight, waveColors } from '@lithium/core'
import { useTrackpadSwipe } from '@/hooks/useTrackpad'
import { AudioLines, ChevronDown, ChevronUp, Eye, EyeOff, Info, type LucideIcon, MicVocal, Moon, Pause, Play, SkipBack, SkipForward, Square, Zap } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { type CSSProperties, Fragment, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type MusicBarProps, Volume } from '@/components/player/MusicBar'
import LyricsPanel, { lyricsNote, useLyrics } from '@/components/player/LyricsPanel'
import { CagedMark, OWN_COLORS, Smoke, usePlayerLogo } from '@/components/player/NoCover'
import NightDrive from '@/components/player/NightDrive'
import QueueCover from '@/components/player/QueueCover'
import Scrubber from '@/components/player/Scrubber'
import SpectrumLine from '@/components/player/SpectrumLine'
import Vinyl, { VinylLabel } from '@/components/player/Vinyl'
import Waves from '@/components/player/Waves'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'
import { type Art, type CoverChange, coverSlid, keyed, pictureOf, useArrival, useCoverChange } from '@/hooks/useCoverChange'
import { goesThrough, LOCK, resist, settle } from '@/hooks/useSwipe'
import { ServerImg } from '@/lib/image'
import { artworkColors } from '@/lib/artworkColors'
import { canDraw3d } from '@/lib/canDraw3d'
import { canDrawWaves } from '@/lib/canDrawWaves'
import { coverAnimation, setCoverAnimation } from '@/lib/coverAnimation'
import { coverGlow, setCoverGlow } from '@/lib/coverGlow'
import { createLongPress, swallowHeldKey } from '@/lib/longPress'
import { createStore } from '@/lib/store'
import { canHearBass, hearBass, logoReacts, membrane, setLogoReacts, setMembrane } from '@/lib/membrane'
import { Link } from '@/lib/nav'
import { closeNowPlaying, leaveNowPlaying, nowPlaying, openedAt } from '@/lib/nowPlaying'
import { onRecord } from '@/lib/turntable'
import { isTv } from '@/lib/tv'
import { type Entry, entryPoster, jump, nextIndex, previousIndex, type Queue, queue, queuePanel } from '@/lib/queue'
import { controlling } from '@/lib/controlling'
import { sleepIn, sleepLabel, sleepTimer } from '@/lib/sleepTimer'
import { cn } from '@/lib/utils'

/** Which control had focus when the player went (a preview between two songs), to give it back. */
let lastFocus: string | undefined
/** The panel open under the controls, kept for the next song. */
let lastPanel: 'details' | 'lyrics' | null = null

/** All but the animation put away ("Hide the player"): kept from song to song, until the player is opened again. */
const hidden = createStore(false)
nowPlaying.subscribe(() => nowPlaying.get() && hidden.set(false))

type Picked = Pick<Art, 'server' | 'poster'>

/**
 * The playing song full screen (Plexamp-style): its cover large, its names, the timeline and every
 * control, over its album's colours. Opened from the music bar; Escape, Back, a swipe down, Down held
 * or the chevron put it away. Drags follow the finger: down (from the top row, the cover or the title)
 * closes, sideways on the cover skips, up opens the queue.
 */
export type NowPlayingProps = MusicBarProps & {
    /** The song's facts (format, genres, equalizer). */ details?: ReactNode
    /** The library song, for its lyrics. */ itemId?: number
    /** Another app's queue, while this one controls it: its covers, no sleep timer, and the bar's top line. `onJump` plays another of its songs. */ remote?: { items: Entry[]; index: number; onJump: (index: number) => Promise<void> }
    /** The song's element, for its cover to move with the bass: music played here only. */ audio?: HTMLMediaElement | null
    /** The queue as this song plays in it. One player stays for them all. */ queue?: Queue
}

/** Whether this device can show an animation: two need a graphics card. */
const canDraw = (id: CoverAnimation) => (id === 'drive' ? canDraw3d() : id === 'waves' ? canDrawWaves() : true)

export default function NowPlaying(props: NowPlayingProps) {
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
  const [tapped, onTap] = useTapped()
  // The button that hides the player shows for a while after the mouse moves, a tap or a key, and as the player opens.
  const [stirred, stir] = useTapped()
  useEffect(() => {
    if (open) stir()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens only
  }, [open])
  // The covers either side in the queue, slid in by a sideways drag.
  const live = queue.use()
  // The one the song came with: a change of both is drawn at once.
  const local = props.queue ?? live
  const q = props.remote ?? local
  // Pictures that couldn't be had, tried again the next time the player opens.
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!open) setFailed((was) => (was.size ? new Set() : was))
  }, [open])
  const onFail = (cover: Picked) => setFailed((was) => (was.has(pictureOf(cover)) ? was : new Set(was).add(pictureOf(cover))))
  // Kept from when it could be drawn: the covers instead.
  const [, redraw] = useState(0)
  const kept = coverAnimation.use()
  const animation = canDraw(kept) ? kept : 'covers'
  const waves = animation === 'waves'
  const glow = coverGlow.use()
  const coverReacts = membrane.use()
  const markReacts = logoReacts.use()
  const hides = hidden.use()
  /** Music without a cover (none, one drawn by the server, or one that can't be had) has no poster at all: the mark takes its place, the same from song to song. So does all music when that's the animation chosen. */
  const own = <T extends Picked>(cover: T): T => (animation !== 'dvd' && hasCover(cover.poster) && !failed.has(pictureOf(cover)) ? cover : { ...cover, poster: null })
  const coverAt = (index: number | null): Picked => (q && index != null && q.items[index] ? own({ server: q.items[index].server, poster: entryPoster(q.items[index]) }) : {})
  // The other app says only where it is in its queue: the covers either side are its neighbours.
  const previousAt = props.remote ? props.remote.index - 1 : local && previousIndex(local)
  const nextAt = props.remote ? props.remote.index + 1 : local && nextIndex(local)
  const art = own({ server, poster, index: (props.remote ?? local)?.index ?? 0 })
  const change = useCoverChange(open, art, props.remote ? undefined : !!local?.back)
  // Dragged there, the new cover is already in the middle.
  const slide = change && !change.slid ? change : null
  const showsLyrics = panel === 'lyrics' && props.itemId != null
  /** What the square shows: another app's queue not known yet has its cover. */
  const shows: CoverAnimation = animation === 'spectrum' || animation === 'drive' || animation === 'vinyl' ? animation : animation === 'queue' && q?.items.length ? 'queue' : art.poster ? 'covers' : 'dvd'
  const spectrum = shows === 'spectrum'
  const drive = shows === 'drive'
  const vinyl = shows === 'vinyl'
  // The song slows down and gathers speed with the record.
  const record = open && vinyl ? props.audio : null
  useEffect(() => (record ? onRecord(record) : undefined), [record])
  /** Behind the whole player: it can be looked at alone. An error always shows. */
  const scene = drive || waves
  const bare = scene && hides && !props.error
  const lines = drive ? twoLines(title) : null
  const room = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const slides = slide && !showsLyrics && shows !== 'queue' && !spectrum && !drive
  // The waves and the record are the same from song to song: only the cover has to be there.
  const { moving, arrived } = useArrival(change, art, [...(slides ? ['cover' as const] : []), ...(waves || vinyl ? [] : ['backdrop' as const])])
  // The logo's colours, not the page's under the player, nor the album's.
  const logo = usePlayerLogo(server)
  const playing = (props.remote ? q?.items[props.remote.index] : local?.items[local.index])?.item
  // The spectrum and the road are in their song's colours where the app isn't already (QueuePlayer): on a TV, and for another app's song.
  const songColors = (spectrum || drive) && (props.remote || isTv()) ? playing?.colors : undefined
  const colored = artworkColors.use()
  const driving = driveColors(colored && art.poster ? playing?.colors : null)
  useArtworkTheme(!open ? undefined : !art.poster ? ((!drive && logo?.colors) || OWN_COLORS) : songColors, true)
  // A new song: the strip a drag moved is back in the middle, as its covers take their new places.
  const song = props.songKey ?? props.remote?.index
  const glide = song == null ? undefined : { place: props.away ? 'away-full' : 'full', song }
  useLayoutEffect(() => {
    const element = strip.current
    if (!element) return
    element.style.transition = element.style.transform = ''
    delete element.dataset.sliding
  }, [song])
  // The options are those of the animation on screen: the logo in a missing cover's place has the logo's.
  const reacts = animationHas(shows, 'react') && !!props.audio && canHearBass(props.audio)
  const heard = reacts ? props.audio! : null
  const covers = keyed([
    { ...art, role: 'now' as const },
    ...(slide ? [{ ...slide.from, role: 'from' as const }] : []),
    ...(props.onNext ? [{ ...coverAt(nextAt), role: 'next' as const }] : []),
    ...(props.onPrevious ? [{ ...coverAt(previousAt), role: 'previous' as const }] : []),
  ])
  // Taken away for a while: the control that had focus gets it back.
  useEffect(() => () => void (lastFocus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-np]')?.dataset.np), [])

  // Smaller on a small phone: all of the player fits over the button that hides it.
  const squared = cn(SQUARE, scene && 'max-md:portrait:max-w-[min(100%,28rem,48dvh,max(12rem,calc(100dvh-31.5rem)))]')
  const square = showsLyrics ? (
    // The lyrics take the cover's place while open, and its square: nothing around them moves.
    <div ref={drive || vinyl ? room : undefined} data-lyrics className={cn(spectrum ? 'spectrum-room' : squared, !drive && 'rounded-xl bg-surface/70 backdrop-blur')}>
      <div className={cn('absolute inset-3', drive && 'drive-lyrics')}>
        {lyrics ? (
          <LyricsPanel lyrics={lyrics} position={position} onSeek={props.onSeek} />
        ) : (
          <p role="status" className="flex h-full items-center justify-center text-center text-lg text-balance text-muted-foreground">
            {lyricsNote(lyricsStatus)}
          </p>
        )}
      </div>
    </div>
  ) : spectrum ? (
    // Nothing in it: the seekbar's line passes there. A sideways swipe still skips.
    <div ref={room} data-drag="cover" className="spectrum-room group/cover touch-none">
      <div ref={strip} className="absolute inset-0" />
      <AnimationMenu />
      <OptionSwitch name="glow" label="Glow" icon={Zap} on={glow} onChange={setCoverGlow} />
    </div>
  ) : drive ? (
    // Nothing in it: the road goes away there, behind everything. A sideways swipe still skips.
    <div ref={room} data-drag="cover" className={cn(squared, 'group/cover touch-none')}>
      <div ref={strip} className="absolute inset-0" />
      <AnimationMenu />
    </div>
  ) : shows === 'queue' ? (
    // No drags here: a finger scrolls the list. The choice has its own strip, clear of the songs.
    <div className={cn(squared, 'flex flex-col overflow-hidden rounded-xl bg-surface/70 p-2 pb-14 backdrop-blur')}>
      <QueueCover items={q!.items} index={q!.index} paused={paused} loading={props.loading && !props.error} onToggle={props.onToggle} onPlay={props.remote?.onJump ?? jump} />
      <AnimationMenu always />
    </div>
  ) : (
    <div ref={vinyl ? room : undefined} data-drag="cover" className={cn(squared, 'group/cover touch-none')}>
      <div ref={strip} className="group/strip absolute inset-0">
        <Membrane audio={art.poster ? heard : null} playing={!paused}>
          {covers.map(({ key, role, ...cover }) => (
            <Cover key={key} role={role} server={cover.server} poster={cover.poster} vinyl={vinyl ? { playing: open && role === 'now' && !paused } : undefined} onReady={role === 'now' ? () => arrived('cover') : undefined} onFail={() => onFail(cover)} className={placeOf(role, slide, moving)}>
              {!cover.poster && !vinyl && <CagedMark start={title} server={cover.server} playing={role === 'now' && !paused} position={role === 'now' ? position : 0} audio={role === 'now' ? heard : null} onReady={role === 'now' ? () => arrived('cover') : undefined} />}
            </Cover>
          ))}
        </Membrane>
      </div>
      <AnimationMenu />
      {reacts && <OptionSwitch name="membrane" label="React to the music" icon={AudioLines} on={shows === 'dvd' ? markReacts : coverReacts} onChange={shows === 'dvd' ? setLogoReacts : setMembrane} />}
    </div>
  )

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(value) => !value && closeNowPlaying()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={sheet}
          {...drag}
          onClick={onTap}
          // Not a finger's: the tap that shows the button would press it. Nor the still mouse's, told again when what's under it changes.
          onPointerMoveCapture={(event) => event.pointerType === 'mouse' && (event.movementX || event.movementY) && stir()}
          onKeyDownCapture={stir}
          data-tapped={tapped || undefined}
          aria-describedby={undefined}
          style={drive ? ({ '--drive': driving.neon } as CSSProperties) : undefined}
          className={cn('now-playing fixed inset-0 z-50 overflow-x-hidden overflow-y-auto bg-background text-foreground outline-none [--sheet-from:translateY(100%)] motion-safe:data-[state=closed]:animate-[sheet-out_300ms_cubic-bezier(0.32,0.72,0,1)]',
            props.remote && 'border-t-2 border-t-primary', drive && 'drive-player', !reopened && 'motion-safe:data-[state=open]:animate-[sheet-in_500ms_cubic-bezier(0.32,0.72,0,1)]')}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            const target = event.currentTarget as HTMLElement
            ;(bare ? target.querySelector<HTMLElement>('[data-np="hide"]') : target.querySelector<HTMLElement>(`[data-np="${lastFocus}"]:not(:disabled)`) ?? target.querySelector<HTMLElement>('[data-np="play"]'))?.focus()
            lastFocus = undefined
          }}
        >
          {/* The cover, blurred, behind everything: the album's colours carry the rest. */}
          {drive ? <NightDrive title={title} song={song} colors={driving} playing={open && !paused} audio={props.audio} room={room} taken={showsLyrics} onFail={() => redraw((n) => n + 1)} />
            : waves ? <Waves colors={waveColors(colored && art.poster ? playing?.colors : null)} playing={open && !paused} audio={props.audio} song={song} text={text} bare={bare} onFail={() => redraw((n) => n + 1)} />
              : vinyl ? <Vinyl light={vinylLight(!art.poster ? logo?.colors : colored ? playing?.colors : null)} playing={open && !paused} room={room} taken={showsLyrics} />
                : <Backdrop art={art} change={change} moving={moving} onReady={() => arrived('backdrop')} near={[coverAt(nextAt), coverAt(previousAt)]} onFail={onFail} playing={!paused} />}
          <div inert={bare} className={cn('relative mx-auto flex min-h-full max-w-6xl flex-col transition-opacity duration-300 motion-reduce:transition-none px-[max(1.25rem,env(safe-area-inset-left),env(safe-area-inset-right))] sm:px-[max(2rem,env(safe-area-inset-left),env(safe-area-inset-right))]',
            // The seekbar in the very middle: as much above as below, and the top row out of the way.
            spectrum ? 'spectrum-page' : 'pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] mac-app:pt-10 short:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
            // Room for the button at the screen's corner, where the controls come down to it.
            scene && 'max-md:pb-[calc(4.5rem+env(safe-area-inset-bottom))]', bare && 'opacity-0')}>
            {/* In the Mac app the window buttons sit above this row; the row drags the window. */}
            <div data-tauri-drag-region data-drag className={cn('flex touch-none items-center justify-between gap-2', spectrum && 'spectrum-top', drive && 'drive-controls drive-names')}>
              <Button variant="ghost" size="icon" aria-label="Close the player" title="Close the player (the music goes on)" data-np="close" onClick={closeNowPlaying}>
                <ChevronDown className="size-6" />
              </Button>
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Now playing</span>
              <Button variant="ghost" size="sm" aria-label={props.closeLabel} title={props.closeLabel} data-np="stop" onClick={() => (closeNowPlaying(), props.onClose())}>
                <Square className="size-3.5 fill-current" aria-hidden /> Stop
              </Button>
            </div>
            <div className={spectrum ? 'spectrum-grid' : 'grid flex-1 content-center items-center gap-6 py-6 md:grid-cols-2 md:gap-12 short:grid-cols-2 short:py-3'}>
              {!spectrum && square}
              <div ref={text} className={spectrum ? 'contents' : cn('flex min-w-0 flex-col gap-5 short:gap-3', drive && 'drive-block')} data-nav-turned={drive || undefined}>
                <div className={spectrum ? 'flex min-h-0 min-w-0 flex-col justify-end gap-4 pb-3 short:gap-2 short:pb-1' : 'contents'}>
                {spectrum && square}
                <div data-drag className={cn('min-w-0 touch-none', drive && 'drive-names')}>
                  <DialogPrimitive.Title className="text-2xl font-semibold text-balance sm:text-3xl short:text-xl">{drive ? <span className="drive-title" data-two={lines ? '' : undefined}>{lines ? <>{lines[0]} <br />{lines[1]}</> : title}</span> : title}</DialogPrimitive.Title>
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
                </div>
                {props.error ? (
                  <p className="flex flex-wrap items-center gap-3 text-sm" role="alert">
                    {props.error}
                  </p>
                ) : (
                  // Taller than it looks, for fingers.
                  <div className={cn('flex flex-col gap-1 text-sm text-muted-foreground tabular-nums', spectrum ? 'relative' : 'py-2')}>
                    {spectrum ? (
                      <SpectrumLine position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} playing={open && !paused} audio={props.audio} song={song} glide={glide} room={room} taken={showsLyrics} />
                    ) : (
                      <Scrubber position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} glide={glide} />
                    )}
                    <div className={cn('flex justify-between', spectrum && 'absolute inset-x-0 top-full', drive && 'drive-names drive-times')}>
                      <span>{formatDuration(position)}</span>
                      <span>{formatDuration(duration)}</span>
                    </div>
                  </div>
                )}
                <div className={spectrum ? 'flex min-w-0 flex-col gap-5 pt-9 pb-6 short:gap-2 short:pt-6' : 'contents'}>
                <div className={cn('flex items-center justify-center gap-4 md:justify-start', drive && 'drive-controls')}>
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
                <div className={cn('flex flex-wrap items-center justify-center gap-1 md:justify-start', drive && 'drive-controls')}>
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
                  <div ref={reveal} data-details className="scroll-mb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3 rounded-xl bg-surface/70 p-4 text-sm backdrop-blur">
                    {props.details}
                  </div>
                )}
                </div>
              </div>
            </div>
          </div>
          {scene && (
            <div className={cn('fixed right-[max(1.25rem,env(safe-area-inset-right))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-10 transition-opacity duration-300 motion-reduce:transition-none', drive && 'drive-controls', !stirred && !tapped && 'opacity-0 [@media(hover:none)]:pointer-events-none')}>
              <Button variant="ghost" size="icon" aria-label={bare ? 'Show the player' : 'Hide the player'} title={bare ? 'Show the player' : 'Hide the player'} data-np="hide" className={cn(!drive && 'bg-black/55 text-white backdrop-blur')}
                // Safari doesn't focus what's clicked: the control that had it is out of reach now.
                onClick={(event) => (event.currentTarget.focus(), hidden.set(!bare))}>
                {bare ? <Eye className="size-5" /> : <EyeOff className="size-5" />}
              </Button>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/**
 * Where a cover of the strip is: the playing one in the middle, the ones either side out of sight until
 * a drag. At a new song the old one stays until the new one is ready, then leaves by a side as the
 * new one comes from the other: to the right going back, else to the left.
 */
function placeOf(role: 'now' | 'from' | 'next' | 'previous', slide: CoverChange | null, moving: boolean) {
  if (role === 'previous') return '-translate-x-[calc(100%+2rem)] invisible group-data-sliding/strip:visible'
  if (role === 'next') return 'translate-x-[calc(100%+2rem)] invisible group-data-sliding/strip:visible'
  if (role === 'from') return moving && cn('cover-out', slide?.back ? '[--cover-way:1.25rem]' : '[--cover-way:-1.25rem]')
  return cn('z-1', slide && (moving ? cn('cover-in', slide.back ? '[--cover-way:-1.25rem]' : '[--cover-way:1.25rem]') : 'opacity-0'))
}

/**
 * The playing cover, blurred, over the whole player. At a new song the one before stays until the new
 * one is ready, then they slide and cross-fade. The ones `near` in the queue load ahead, unseen.
 * Music without a cover has the smoke instead, which only fades.
 */
function Backdrop({ art, change, moving, onReady, near, onFail, playing }: { art: Art; change: CoverChange | null; moving: boolean; onReady: () => void; near: Picked[]; onFail: (cover: Picked) => void; playing: boolean }) {
  const layers = keyed([{ ...art, role: 'now' }, ...(change ? [{ ...change.from, role: 'from' }] : []), ...near.filter((cover) => cover.poster).map((cover) => ({ ...cover, role: 'near' }))])
  const back = change?.back
  return layers.map(({ key, role, server, poster }) => !poster ? (
    <Smoke key={key} server={server} playing={playing} role={!change ? undefined : role === 'from' ? (moving ? 'out' : undefined) : moving ? 'in' : 'hidden'} onReady={role === 'now' ? onReady : undefined} />
  ) : (
    <Picture
      key={key}
      server={server}
      src={poster}
      // Blurred this much, a tiny picture looks the same.
      width={48}
      aria-hidden
      onFail={() => onFail({ server, poster })}
      data-backdrop={role === 'now' ? '' : role}
      onReady={role === 'now' ? onReady : undefined}
      className={cn(
        'pointer-events-none object-cover',
        role === 'near' ? 'fixed top-0 left-0 size-px opacity-0' : 'backdrop-layer',
        role === 'from' && (moving ? cn('backdrop-out', back ? '[--backdrop-way:6.25rem]' : '[--backdrop-way:-6.25rem]') : 'opacity-35'),
        role === 'now' && (change && !moving ? 'opacity-0' : 'opacity-35'),
        role === 'now' && change && moving && cn('backdrop-in', back ? '[--backdrop-way:-6.25rem]' : '[--backdrop-way:6.25rem]'),
      )}
    />
  ))
}

/** A server picture that says when it can be drawn (decoded, or failed): `onReady`, at once if it already is. */
function Picture({ onReady, src, ...props }: { onReady?: () => void; src?: string | null; server?: string; width: number; className?: string; onFail?: () => void; 'aria-hidden'?: boolean; 'data-backdrop'?: string }) {
  const [ready, setReady] = useState(!src)
  // Each render: the picture may have come before it was asked about.
  useLayoutEffect(() => {
    if (ready) onReady?.()
  })
  const done = () => setReady(true)
  return src ? <ServerImg {...props} src={src} alt="" onLoad={(event) => void event.currentTarget.decode().then(done, done)} onError={done} /> : null
}

/**
 * A cover in the strip the cover drag moves (the playing song's, or the one either side, apart by a
 * gap and shown only while it slides: whole covers go by, not pictures inside a frame).
 */
function Cover({ role, server, poster, className, vinyl, onReady, onFail, children }: { role: string; /** Round, on the record, and turning with it while it's `playing`. */ vinyl?: { playing: boolean }; server?: string; poster?: string | null; className?: string | false | null; onReady?: () => void; onFail: () => void; /** In place of the picture, when there is none. */ children?: ReactNode }) {
  const picture = <Picture server={server} src={poster} width={640} className="absolute inset-0 size-full object-cover" onReady={onReady} onFail={onFail} />
  if (vinyl)
    return (
      <div data-cover={role} className={cn('absolute inset-0', className)}>
        <VinylLabel server={server} playing={vinyl.playing} onReady={poster ? undefined : onReady}>{poster ? picture : null}</VinylLabel>
      </div>
    )
  return (
    <div data-cover={role} className={cn('absolute inset-0 grid place-items-center overflow-hidden rounded-xl', !children && 'bg-surface-raised shadow-2xl', className)}>
      {children || picture}
    </div>
  )
}

/**
 * Moves the covers like a loudspeaker membrane with the song's bass while "React to the music" is on
 * (`createMembrane`: a spring, so it punches and settles, never jitters). It eases in and out when
 * turned on or off, paused or played. Frames run only while it moves. Without `audio`, still.
 */
function Membrane({ audio, playing, children }: { audio: HTMLMediaElement | null; playing: boolean; children: ReactNode }) {
  const on = membrane.use()
  const cover = useRef<HTMLDivElement>(null)
  const [motion] = useState(createMembrane)
  const hearing = useRef<ReturnType<typeof hearBass>>(null)
  useEffect(() => {
    const element = cover.current
    if (!element || !audio) return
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
  // Gone (closed, the lyrics in its place), or another song's element: the app stops listening to this one.
  useEffect(
    () => () => {
      hearing.current?.stop()
      hearing.current = null
      if (cover.current) cover.current.style.transform = ''
    },
    [audio],
  )
  return (
    // Isolated: the covers' own order stays inside, under the choices over them.
    <div ref={cover} data-membrane className={cn('absolute inset-0 isolate', audio && 'will-change-transform')}>
      {children}
    </div>
  )
}

/** The cover's square, kept by whatever takes its place. */
const SQUARE = 'relative mx-auto aspect-square w-full max-w-[min(100%,28rem,48dvh)] md:max-w-[min(100%,36rem,72dvh)] short:max-w-[min(100%,calc(100dvh-5.5rem-env(safe-area-inset-bottom)))]'
/** A pill over the cover's bottom corner: shown on hover or focus, and while its menu is open. On a touch screen, for a while after a tap anywhere in the player (`useTapped`): hidden, it takes none. Always on a TV. */
const PILL = 'absolute bottom-3 flex cursor-pointer items-center gap-2 rounded-full bg-black/55 text-white opacity-0 backdrop-blur transition-opacity duration-200 group-hover/cover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 focus-visible:opacity-100 has-[:focus-visible]:opacity-100 data-[state=open]:opacity-100 in-data-tapped:opacity-100 [@media(hover:none)]:not-in-data-tapped:not-in-[.tv]:pointer-events-none [@media(hover:none)]:in-[.tv]:opacity-100'

/** An animation was just picked: its menu, drawn anew with what it chose, takes the focus back. */
let picked = false

/** What shows in the cover's square, chosen at its bottom left. */
function AnimationMenu({ always }: { /** Shown without hover or focus, but on a touch screen. */ always?: boolean }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (picked) button.current?.focus()
  }, [])
  const chosen = coverAnimation.use()
  const label = COVER_ANIMATIONS.find((a) => a.id === (canDraw(chosen) ? chosen : 'covers'))!.label
  return (
    <DropdownMenu>
      <DropdownMenuTrigger ref={button} data-np="animation" aria-label={`Animation: ${label}`} title="Animation" className={cn(PILL, 'left-3 h-8 pr-2.5 pl-3 text-sm', always && '[@media(hover:hover)]:opacity-100')}>
        {label}
        <ChevronUp className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="z-[60]">
        <DropdownMenuRadioGroup value={chosen} onValueChange={(id) => {
          picked = true
          setTimeout(() => (picked = false), 200)
          setCoverAnimation(id as CoverAnimation)
        }}>
          {COVER_ANIMATIONS.filter(({ id }) => canDraw(id)).map(({ id, label }) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The option of what shows ("React to the music", "Glow"), at the cover's bottom right. */
function OptionSwitch({ name, label, icon: Icon, on, onChange }: { name: string; label: string; icon: LucideIcon; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={cn(PILL, 'right-3 py-1.5 pr-1.5 pl-2.5')} title={label}>
      <Icon className="size-4" aria-hidden />
      {/* Over any artwork: a light track and a white thumb read on the dark pill, off as well as on. */}
      <Switch data-np={name} aria-label={label} checked={on} onCheckedChange={onChange} className="data-[state=unchecked]:bg-white/30! [&_[data-slot=switch-thumb]]:bg-white!" />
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
  // When a drag last ended: the click that follows it, on what was dragged, isn't a tap. One on a button is.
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
      // Skipping, the covers stay where they slid until the next song puts the strip back in the middle.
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
      if (event.timeStamp - ended.current < 400 && (event.target as Element).closest('[data-drag]')) (event.preventDefault(), event.stopPropagation())
    },
  }
}

/** Whether the player was tapped (or what calls it happened) in the last 4 seconds. On the click, a tap's last event: what it shows isn't what it presses. */
function useTapped(): [boolean, () => void] {
  const [tapped, setTapped] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return [tapped, () => {
    clearTimeout(timer.current)
    setTapped(true)
    timer.current = setTimeout(() => setTapped(false), 4000)
  }]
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
