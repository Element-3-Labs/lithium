import { volumeOnDevice } from '@/lib/phone'
import { formatDuration } from '@lithium/core'
import { ChevronUp, Music, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from 'lucide-react'
import { type ComponentProps, type CSSProperties, Fragment, type ReactNode, type Ref, useRef } from 'react'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { dockedBar } from '@/lib/floatingUi'
import { useSwipe } from '@/hooks/useSwipe'
import { type Glide, useTrackGlide } from '@/hooks/useTrackGlide'
import { useTrackpadSwipe } from '@/hooks/useTrackpad'

export type MusicBarProps = {
  barRef?: Ref<HTMLDivElement>
  /** The region's name, for screen readers. */
  label: string
  className?: string
  title: string
  poster?: string | null
  server?: string
  /** Where the cover and the title go (the album). */
  to?: string
  /** Artist and album, each opening its page; else `subtitle` as plain text. */
  links?: { name: string; to: string }[]
  subtitle?: string
  /** What plays the song ("Radio · House"), first on the line under the title. */
  source?: string
  /** Shown on hover or focus of the song (`cardId` describes the title). */
  card?: ReactNode
  cardId?: string
  paused: boolean
  loading?: boolean
  /** In place of the timeline: what went wrong, and a way to try again. */
  error?: ReactNode
  position: number
  duration: number
  /** What tells one play from the next: at another, the seekbar goes to its place rather than jump there. */
  songKey?: string
  buffered: { start: number; end: number }[]
  volume: number
  muted: boolean
  onPrevious?: () => void
  onToggle: () => void
  onNext?: () => void
  onSeek: (seconds: number) => void
  onVolume: (volume: number) => void
  onMute: () => void
  onClose: () => void
  closeLabel: string
  /** Buttons before the volume (the queue's, the app picker). */
  actions?: ReactNode
  /** Another app's song, while this one controls it: a bar of its own. */
  away?: boolean
  /** The audio element's slot. */
  children?: ReactNode
  /** Opens the full-screen player: the cover and the title do, and a swipe up. On phones, the bar then keeps only the essentials. */
  onExpand?: () => void
}

/**
 * The music player along the bottom (not a dialog): pages stay usable above it, and arrows move
 * focus between its buttons like anywhere else. The same bar plays here or drives another app.
 */
export default function MusicBar(props: MusicBarProps) {
  const { title, poster, server, paused, position, duration } = props
  const { onExpand } = props
  const glide = (place: string) => (props.songKey == null ? undefined : { place: `${props.away ? 'away-' : ''}${place}`, song: props.songKey })
  // On phones, what the full player has: the queue's buttons, the app picker and stop.
  const slim = onExpand && 'hidden sm:inline-flex'
  const ways = { left: props.onNext, right: props.onPrevious, up: onExpand }
  const swipe = useSwipe(ways)
  // The same with two fingers on a trackpad.
  const bar = useRef<HTMLDivElement | null>(null)
  useTrackpadSwipe(bar, ways, !!onExpand)
  const ref = (el: HTMLDivElement | null) => {
    bar.current = el
    if (typeof props.barRef === 'function') props.barRef(el)
    else if (props.barRef) props.barRef.current = el
  }
  return (
    <div ref={ref} data-swipes={onExpand ? '' : undefined} data-bottom-bar role="region" aria-label={props.label} className={cn(dockedBar, '@container', onExpand && 'touch-none', props.className)} {...(onExpand && swipe)}>
      {props.children}
      {/* A bar too narrow for its timeline (it needs about 64rem beside the song and the buttons): a line along its top shows how far the song is. */}
      {duration > 0 && (
        <div className="pointer-events-none absolute inset-x-3 top-0 h-0.5 overflow-hidden rounded-full @5xl:hidden" aria-hidden>
          <Line fraction={Math.min(1, position / duration)} glide={glide('line')} />
        </div>
      )}
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        {/* The song, and on hover or focus its card. The cover and the title open the album, the names their pages. */}
        <div className="group/song relative flex min-w-0 flex-1 items-center gap-3 sm:w-64 sm:flex-none">
          {/* A note under the cover: what shows when the album has none (or it can't load). */}
          {(() => {
            const cover = (
              <>
                <Music className="size-5 text-muted-foreground" aria-hidden="true" />
                {poster && <ServerImg server={server} src={poster} width={48} alt="" className="absolute inset-0 size-full object-cover" />}
              </>
            )
            const coverClass = 'relative grid size-12 flex-none place-items-center overflow-hidden rounded-md bg-surface-raised'
            return onExpand ? (
              <button type="button" tabIndex={-1} aria-hidden className={cn(coverClass, 'cursor-pointer')} onClick={onExpand}>
                {cover}
                {/* On hover, or while the title has keyboard focus: the full-screen player comes up from here. */}
                <span
                  data-expand-hint
                  className="absolute inset-0 grid place-items-center bg-black/55 text-white opacity-0 transition-opacity duration-150 group-hover/song:opacity-100 group-has-[[data-expand]:focus-visible]/song:opacity-100 motion-reduce:transition-none"
                >
                  <ChevronUp className="size-6" strokeWidth={2.5} />
                </span>
              </button>
            ) : (
              <MaybeLink to={props.to} tabIndex={-1} aria-hidden className={coverClass}>
                {cover}
              </MaybeLink>
            )
          })()}
          <span className="min-w-0">
            {onExpand ? (
              <button type="button" data-expand aria-haspopup="dialog" aria-describedby={props.cardId} className="block max-w-full cursor-pointer truncate rounded-sm text-left font-medium hover:underline" onClick={onExpand}>
                {title}
              </button>
            ) : (
              <MaybeLink to={props.to} aria-describedby={props.cardId} className="block truncate rounded-sm font-medium hover:underline">
                {title}
              </MaybeLink>
            )}
            {props.links?.length ? (
              // Truncating clips what overflows: the padding leaves the links' focus ring room, the margins undo it.
              <span className="-m-1 block truncate p-1 text-sm text-muted-foreground">
                {props.source && <span className="text-foreground/80">{props.source}</span>}
                {props.links.map((part, index) => (
                  <Fragment key={part.to}>
                    {(index > 0 || props.source) && ' · '}
                    <Link to={part.to} className="rounded-sm outline-offset-0! hover:text-foreground hover:underline">
                      {part.name}
                    </Link>
                  </Fragment>
                ))}
              </span>
            ) : (
              (props.source || props.subtitle) && <span className="block truncate text-sm text-muted-foreground">{[props.source, props.subtitle].filter(Boolean).join(' · ')}</span>
            )}
          </span>
          {props.card}
        </div>
        <div className={cn('flex flex-none items-center gap-1', onExpand && 'max-sm:-mr-2')}>
          <Button variant="ghost" size="icon" aria-label="Previous track" disabled={!props.onPrevious} onClick={props.onPrevious}>
            <SkipBack className="size-5 fill-current" />
          </Button>
          <Button size="icon" className="size-11 rounded-full" aria-label={paused ? `Play ${title}` : `Pause ${title}`} onClick={props.onToggle} disabled={!!props.error}>
            {props.loading && !props.error ? (
              <span className="size-5 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
            ) : paused ? (
              <Play className="size-5 fill-current" />
            ) : (
              <Pause className="size-5 fill-current" />
            )}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next track" disabled={!props.onNext} onClick={props.onNext}>
            <SkipForward className="size-5 fill-current" />
          </Button>
        </div>
        {props.error ? (
          <p className="flex min-w-0 flex-1 items-center gap-3 text-sm" role="alert">
            {props.error}
          </p>
        ) : (
          <div className="hidden min-w-0 flex-1 items-center gap-3 text-sm text-muted-foreground tabular-nums @5xl:flex">
            <span>{formatDuration(position)}</span>
            <div className="min-w-0 flex-1">
              <Scrubber position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} glide={glide('bar')} />
            </div>
            <span>{formatDuration(duration)}</span>
          </div>
        )}
        {/* On phones with the full player, everything here lives in it: the group goes, and its gap. */}
        <div className={cn('ml-auto flex flex-none items-center gap-1', onExpand && 'max-sm:hidden')}>
          <span className={cn('flex items-center gap-1', onExpand && 'hidden sm:flex')}>{props.actions}</span>
          <Volume {...props} />
          <Button variant="ghost" size="icon" className={slim} aria-label={props.closeLabel} onClick={props.onClose}>
            <X className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** How far the song is, along the top of a narrow bar. */
function Line({ fraction, glide }: { fraction: number; glide?: Glide }) {
  const { at } = useTrackGlide(glide, fraction)
  return <div data-line className="h-full bg-primary" style={{ width: `${at * 100}%` }} />
}

/** Mute and the volume slider, from wide enough windows on. */
export function Volume(props: Pick<MusicBarProps, 'volume' | 'muted' | 'onMute' | 'onVolume'>) {
  const { muted, volume } = props
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const level = muted ? 0 : volume
  if (volumeOnDevice()) return null
  return (
    <>
          <Button variant="ghost" size="icon" className="hidden md:inline-flex" aria-label={muted ? 'Unmute' : 'Mute'} onClick={props.onMute}>
            <VolumeIcon className="size-5" />
          </Button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={level}
            aria-label="Volume"
            aria-keyshortcuts="Enter"
            aria-description="Press OK to change"
            aria-valuetext={`${Math.round(level * 100)}%`}
            className="player-range player-volume hidden w-24 lg:block"
            style={{ '--fill': `${level * 100}%` } as CSSProperties}
            onChange={(event) => props.onVolume(Number(event.target.value))}
          />
    </>
  )
}

export function MaybeLink({ to, ...props }: { to?: string } & Omit<ComponentProps<typeof Link>, 'to'>) {
  return to ? <Link to={to} {...props} /> : <span className={props.className}>{props.children}</span>
}
