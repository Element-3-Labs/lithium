import { FRAME_SETTLE_MS, formatDuration, framePath, nudge, SCRUB_HELD_STEP, SCRUB_SETTLE_MS, SCRUB_STEP } from '@lithium/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Glide, useTrackGlide } from '@/hooks/useTrackGlide'
import { useImageSrc } from '@/lib/image'

export type ScrubberProps = {
  position: number
  duration: number
  /** Loaded parts of the file, as fractions of its duration. */
  buffered: { start: number; end: number }[]
  onSeek: (seconds: number) => void
  /** The file whose frames to preview, and its server (none for a downloaded copy). */
  fileId?: number
  server?: string
  /** Something else draws the bar's played part (the full player's spectrum line): told where the handle is (0 to 1), at each change. */
  onHandle?: (fraction: number) => void
  /** Music: at another song the handle goes to its place, rather than jump there. */
  glide?: Glide
}

/** Width of the preview frame in CSS pixels; the bubble is that wide with it. */
const PREVIEW = 192
/** Half the time bubble's width at most, so it stays over the bar at either end. */
const TIP_HALF = 40

/** `value`, once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/**
 * The frame at the scrubbed time, made by the server on demand (nothing stored there): asked once
 * the time rests, and the last one stays until the next has loaded, so a scrub doesn't flicker.
 */
function Preview({ path, server }: { path: string | null; server?: string }) {
  const src = useImageSrc(path, server)
  const [shown, setShown] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (!src) return
    const image = new Image()
    image.onload = () => setShown(src)
    image.onerror = () => setFailed(src)
    image.src = src
    return () => {
      image.onload = image.onerror = null
    }
  }, [src])
  if (!shown || shown === failed) return null
  return <img src={shown} alt="" width={PREVIEW} className="mb-1 aspect-video rounded-sm bg-black object-contain" data-testid="scrub-frame" />
}

/** The position slider: what is loaded behind the handle, and the time under the pointer or at the handle while focused. */
export default function Scrubber({ position, duration, buffered, onSeek, fileId, server, onHandle, glide }: ScrubberProps) {
  const [scrubbing, setScrubbing] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  // After a seek the handle stays on its target until playback gets there (the old position
  // would show for a moment, so it jumped back first); 5 s at most.
  const [landing, setLanding] = useState<number | null>(null)
  const value = scrubbing ?? landing ?? position
  const seekTo = (to: number) => {
    setLanding(to)
    onSeek(to)
  }
  useEffect(() => {
    if (landing != null && Math.abs(position - landing) < 2) setLanding(null)
  }, [landing, position])
  useEffect(() => {
    if (landing == null) return
    const giveUp = setTimeout(() => setLanding(null), 5000)
    return () => clearTimeout(giveUp)
  }, [landing])
  // Arrows move the handle freely; the seek happens once they settle, on OK, or when leaving it.
  const input = useRef<HTMLInputElement | null>(null)
  const target = useRef<number | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const finish = (keep: boolean) => {
    clearTimeout(settle.current)
    const to = target.current
    target.current = null
    // Nothing set with the arrows (a mouse drag): the browser's own change event seeks.
    if (to == null) return
    if (keep) seekTo(to)
    setScrubbing(null)
  }
  const finishRef = useRef(finish)
  finishRef.current = finish
  useEffect(() => {
    const element = input.current
    if (!element) return
    const ended = (event: Event) => finishRef.current((event as CustomEvent<boolean>).detail)
    element.addEventListener('adjustend', ended)
    return () => {
      element.removeEventListener('adjustend', ended)
      clearTimeout(settle.current)
    }
  }, [])
  const fraction = (t: number) => (duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0)
  // The browser puts the handle on whole seconds: what is drawn elsewhere ends right there.
  const { at: played, moving, stop } = useTrackGlide(glide, fraction(onHandle ? Math.round(value) : value))
  useLayoutEffect(() => {
    if (scrubbing != null || landing != null) stop()
  }, [scrubbing, landing, stop])
  useLayoutEffect(() => onHandle?.(played), [onHandle, played])
  const tip = hover ?? (focused || scrubbing != null ? value : null)
  const frame = useSettled(tip != null && fileId != null && duration > 0 ? framePath(fileId, tip, duration) : null, FRAME_SETTLE_MS)
  const half = fileId != null ? PREVIEW / 2 + 4 : TIP_HALF

  return (
    <div className="relative flex h-6 items-center">
      {/* What is drawn elsewhere, up to the handle's middle, stays clear: this would pale it. */}
      <div data-rail className="pointer-events-none absolute inset-x-0 h-1 overflow-hidden rounded-full bg-white/20" style={onHandle && { clipPath: `inset(0 0 0 calc(8px + (100% - 16px) * ${played}))` }}>
        {buffered.map((range) => (
          <div key={range.start} className="absolute inset-y-0 bg-white/35" style={{ left: `${range.start * 100}%`, width: `${(range.end - range.start) * 100}%` }} />
        ))}
        {!onHandle && <div data-played className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${played * 100}%` }} />}
      </div>
      {tip != null && duration > 0 && (
        <span
          className="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center rounded-md bg-black/85 p-1 text-sm tabular-nums"
          style={{ left: `clamp(${half}px, ${fraction(tip) * 100}%, calc(100% - ${half}px))` }}
          aria-hidden="true"
          data-testid="scrub-tip"
        >
          {fileId != null && <Preview path={frame} server={server} />}
          <span className="px-1">{formatDuration(tip)}</span>
        </span>
      )}
      <input
        type="range"
        min="0"
        // On its way to another song: anywhere, even while that one's length isn't known.
        max={duration || (moving ? 1 : 0)}
        step={moving ? 'any' : '1'}
        value={moving ? played * (duration || 1) : value}
        className="player-range relative w-full"
        aria-label="Position"
        aria-keyshortcuts="Enter"
        aria-description="Press OK to seek"
        aria-valuetext={`${formatDuration(value)} of ${formatDuration(duration)}`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setHover(((event.clientX - box.left) / box.width) * duration)
        }}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // React's onChange is the input event; the native change event commits the seek.
        onChange={(event) => setScrubbing(Number(event.target.value))}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          // Our own steps instead of the browser's 1 s, which would also seek on every press.
          event.preventDefault()
          const step = (event.repeat ? SCRUB_HELD_STEP : SCRUB_STEP) * (event.key === 'ArrowLeft' ? -1 : 1)
          const next = nudge(target.current ?? position, step, duration)
          target.current = next
          setScrubbing(next)
          clearTimeout(settle.current)
          settle.current = setTimeout(() => finishRef.current(true), SCRUB_SETTLE_MS)
        }}
        ref={(element) => {
          input.current = element
          if (!element) return
          element.onchange = () => {
            seekTo(Number(element.value))
            // After React's own handler: WebKit sends a click as `change` alone, which React
            // also reports as an edit and would set the scrubbing value again, freezing the bar.
            setTimeout(() => setScrubbing(null))
          }
        }}
      />
    </div>
  )
}
