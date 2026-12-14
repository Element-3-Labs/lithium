import { volumeOnDevice } from '@/lib/phone'
import { BACK_STEP, endsAt, formatDuration, FORWARD_STEP, remaining } from '@lithium/core'
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Info, ListVideo, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react'
import TileBadge from '@/components/TileBadge'
import { Link } from '@/lib/nav'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import { cn } from '@/lib/utils'
import { createLongPress } from '@/lib/longPress'
import Scrubber from './Scrubber'

type Props = {
  visible: boolean
  title: string
  subtitle?: string
  poster?: string | null
  server: string | null
  audioOnly: boolean
  /** Played from this device's copy. */
  offline?: boolean
  /** The server's file playing, for the seek preview frames (none for a copy or audio). */
  fileId?: number
  /** The pages the title and the line under it open (leaving the player). */
  to?: string
  subtitleTo?: string
  /** Shown on hover or focus of the title: what plays (`id` describes the title). */
  card?: ReactNode
  cardId?: string
  paused: boolean
  position: number
  duration: number
  buffered: { start: number; end: number }[]
  volume: number
  muted: boolean
  fullscreen: boolean
  onClose: () => void
  onSeek: (seconds: number) => void
  /** ⟲ / ⟳ by `seconds` (negative: back); else a seek from the position. */
  onSkip?: (seconds: number) => void
  onToggle: () => void
  onNext?: () => void
  onEpisodes?: () => void
  onSettings?: () => void
  onInfo?: () => void
  onVolume: (volume: number) => void
  onMute: () => void
  onFullscreen: () => void
  /** Extra buttons on top (the queue's). */
  actions?: ReactNode
}

/** The player's controls, Plex-style: back and info on top; title, transport and options at the bottom. */
export default function Controls(props: Props) {
  const { visible, title, subtitle, poster, server, audioOnly, paused, position, duration, volume, muted, fullscreen } = props
  const shown = visible ? 'opacity-100' : 'pointer-events-none opacity-0'
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const skip = props.onSkip ?? ((seconds: number) => props.onSeek(position + seconds))
  const FullscreenIcon = fullscreen ? Minimize : Maximize
  const fullscreenLabel = fullscreen ? 'Exit full screen' : 'Full screen'
  // A finger has no hover: holding the title shows its card for a few seconds (a tap opens its page).
  const [held, setHeld] = useState(false)
  const press = useMemo(() => createLongPress(() => setHeld(true)), [])
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setHeld(false), 5000)
    return () => clearTimeout(timer)
  }, [held])

  return (
    <>
      <div data-controls className={cn('absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-gradient-to-b from-black/90 to-transparent px-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-16 sm:px-6 sm:pt-5 transition-opacity duration-200', shown)}>
        <Button variant="ghost" size="icon-lg" aria-label="Close player" onClick={props.onClose}>
          <ArrowLeft className="size-6" />
        </Button>
        <span className="flex-1" />
        {props.actions}
        {props.onInfo && (
          <Button variant="ghost" size="icon-lg" aria-label="Stream info" onClick={props.onInfo}>
            <Info className="size-5" />
          </Button>
        )}
        {!audioOnly && (
          <Button variant="ghost" size="icon-lg" aria-label={fullscreenLabel} onClick={props.onFullscreen}>
            <FullscreenIcon className="size-5" />
          </Button>
        )}
      </div>

      <div
        data-controls
        className={cn(
          // The music bar's surface; with Floating UI, inset with rounded corners like it.
          'absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 border-t border-border bg-surface/95 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur sm:px-8 sm:pt-5 sm:pb-6 [@media(max-height:30rem)]:gap-2 [@media(max-height:30rem)]:pt-3 [@media(max-height:30rem)]:pb-3 transition-opacity duration-200 floating:inset-x-4 floating:bottom-4 floating:rounded-xl floating:border floating:shadow-lg', shown)}>
        <Scrubber position={position} duration={duration} buffered={props.buffered} onSeek={props.onSeek} fileId={props.offline || props.audioOnly ? undefined : props.fileId} server={props.server ?? undefined} />
        <div className="flex items-baseline justify-between text-sm text-white/80 tabular-nums">
          <span>{formatDuration(position)}</span>
          <span>
            {duration > 0 && <span className="mr-3 text-xs text-white/60">Ends at {endsAt(new Date(), position, duration)}</span>}
            <span aria-label="Time left">−{formatDuration(remaining(position, duration))}</span>
          </span>
        </div>

        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-6">
          {/* The title, and on hover or focus its card. The poster and the title open its page. */}
          <div
            className="group/video relative col-span-2 flex min-w-0 items-center gap-4 [-webkit-touch-callout:none] sm:col-span-1"
            data-held={held || undefined}
            onTouchStart={() => press.start()}
            onTouchMove={() => press.cancel()}
            // A long press doesn't also open the page.
            onTouchEnd={(event) => press.end() === 'long' && event.preventDefault()}
            onContextMenu={(event) => held && event.preventDefault()}
          >
            {poster &&
              (props.to ? (
                <Link to={props.to} onClick={props.onClose} tabIndex={-1} aria-hidden className="hidden flex-none sm:block">
                  <ServerImg server={server ?? undefined} src={poster} width={112} alt="" className="h-16 w-auto max-w-28 rounded-md object-cover shadow-lg" />
                </Link>
              ) : (
                <ServerImg server={server ?? undefined} src={poster} width={112} alt="" className="hidden h-16 w-auto max-w-28 flex-none rounded-md object-cover shadow-lg sm:block" />
              ))}
            <div className="min-w-0">
              {props.to ? (
                <Link to={props.to} onClick={props.onClose} aria-describedby={props.cardId} className="block truncate rounded-sm text-lg font-semibold hover:underline">
                  {title}
                </Link>
              ) : (
                <p className="truncate text-lg font-semibold" aria-describedby={props.cardId}>
                  {title}
                </p>
              )}
              {(subtitle || props.offline) && (
                <p className="flex min-w-0 items-center gap-2 text-sm text-white/70">
                  {props.offline && <TileBadge state="offline" inline />}
                  {subtitle &&
                    (props.subtitleTo ? (
                      <Link to={props.subtitleTo} onClick={props.onClose} className="truncate rounded-sm hover:text-white hover:underline">
                        {subtitle}
                      </Link>
                    ) : (
                      <span className="truncate">{subtitle}</span>
                    ))}
                </p>
              )}
            </div>
            {props.card}
          </div>

          <div className="-ml-2 flex items-center gap-1 sm:ml-0 sm:gap-2">
            <Button variant="ghost" size="icon-lg" className="size-12" aria-label="Back 10 seconds" onClick={() => skip(-BACK_STEP)}>
              <RotateCcw className="size-6" />
            </Button>
            <Button size="icon-lg" className="size-14 rounded-full sm:size-16 [@media(max-height:30rem)]:size-12" aria-label={paused ? 'Play' : 'Pause'} data-autofocus onClick={props.onToggle}>
              {paused ? <Play className="size-7 fill-current" /> : <Pause className="size-7 fill-current" />}
            </Button>
            <Button variant="ghost" size="icon-lg" className="size-12" aria-label="Forward 30 seconds" onClick={() => skip(FORWARD_STEP)}>
              <RotateCw className="size-6" />
            </Button>
            {props.onNext && (
              <Button variant="ghost" size="icon-lg" className="size-12" aria-label="Next episode" onClick={props.onNext}>
                <SkipForward className="size-6" />
              </Button>
            )}
          </div>

          <div className="flex items-center justify-end gap-1">
            {props.onEpisodes && (
              <Button variant="ghost" size="icon-lg" aria-label="Episodes" onClick={props.onEpisodes}>
                <ListVideo className="size-5" />
              </Button>
            )}
            {props.onSettings && (
              <Button variant="ghost" size="icon-lg" aria-label="Settings" onClick={props.onSettings}>
                <Settings className="size-5" />
              </Button>
            )}
            {/* A phone or tablet sets the volume with its own buttons. */}
            {!volumeOnDevice() && (
              <>
                <Button variant="ghost" size="icon-lg" className="max-sm:hidden" aria-label={muted ? 'Unmute' : 'Mute'} onClick={props.onMute}>
                  <VolumeIcon className="size-5" />
                </Button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={muted ? 0 : volume}
                  aria-label="Volume"
                  aria-keyshortcuts="Enter"
                  aria-description="Press OK to change"
                  aria-valuetext={`${Math.round((muted ? 0 : volume) * 100)}%`}
                  className="player-range player-volume hidden w-24 md:block"
                  style={{ '--fill': `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
                  onChange={(event) => props.onVolume(Number(event.target.value))}
                />
              </>
            )}
            {/* On phones, full screen is at the top only. */}
            {!audioOnly && (
              <Button variant="ghost" size="icon-lg" className="max-sm:hidden" aria-label={fullscreenLabel} onClick={props.onFullscreen}>
                <FullscreenIcon className="size-5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
