import { formatDuration } from '@lithium/core'
import { Music, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from 'lucide-react'
import { type ComponentProps, type CSSProperties, Fragment, type ReactNode, type Ref } from 'react'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { dockedBar } from '@/lib/floatingUi'

type Props = {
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
  /** Shown on hover or focus of the song (`cardId` describes the title). */
  card?: ReactNode
  cardId?: string
  paused: boolean
  loading?: boolean
  /** In place of the timeline: what went wrong, and a way to try again. */
  error?: ReactNode
  position: number
  duration: number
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
  /** The audio element's slot. */
  children?: ReactNode
}

/**
 * The music player along the bottom (not a dialog): pages stay usable above it, and arrows move
 * focus between its buttons like anywhere else. The same bar plays here or drives another app.
 */
export default function MusicBar(props: Props) {
  const { title, poster, server, paused, muted, volume, position, duration } = props
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const level = muted ? 0 : volume
  return (
    <div ref={props.barRef} role="region" aria-label={props.label} className={cn(dockedBar, props.className)}>
      {props.children}
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        {/* The song, and on hover or focus its card. The cover and the title open the album, the names their pages. */}
        <div className="group/song relative flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          {/* A note under the cover: what shows when the album has none (or it can't load). */}
          <MaybeLink to={props.to} tabIndex={-1} aria-hidden className="relative grid size-12 flex-none place-items-center overflow-hidden rounded-md bg-surface-raised">
            <Music className="size-5 text-muted-foreground" aria-hidden="true" />
            {poster && <ServerImg server={server} src={poster} width={48} alt="" className="absolute inset-0 size-full object-cover" />}
          </MaybeLink>
          <span className="min-w-0">
            <MaybeLink to={props.to} aria-describedby={props.cardId} className="block truncate rounded-sm font-medium hover:underline">
              {title}
            </MaybeLink>
            {props.links?.length ? (
              <span className="block truncate text-sm text-muted-foreground">
                {props.links.map((part, index) => (
                  <Fragment key={part.to}>
                    {index > 0 && ' · '}
                    <Link to={part.to} className="rounded-sm hover:text-foreground hover:underline">
                      {part.name}
                    </Link>
                  </Fragment>
                ))}
              </span>
            ) : (
              props.subtitle && <span className="block truncate text-sm text-muted-foreground">{props.subtitle}</span>
            )}
          </span>
          {props.card}
        </div>
        <div className="flex flex-none items-center gap-1">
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
          <div className="hidden min-w-0 flex-1 items-center gap-3 text-sm text-muted-foreground tabular-nums sm:flex">
            <span>{formatDuration(position)}</span>
            <div className="min-w-0 flex-1">
              <Scrubber position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} />
            </div>
            <span>{formatDuration(duration)}</span>
          </div>
        )}
        <div className="ml-auto flex flex-none items-center gap-1">
          {props.actions}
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
          <Button variant="ghost" size="icon" aria-label={props.closeLabel} onClick={props.onClose}>
            <X className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

export function MaybeLink({ to, ...props }: { to?: string } & Omit<ComponentProps<typeof Link>, 'to'>) {
  return to ? <Link to={to} {...props} /> : <span className={props.className}>{props.children}</span>
}
