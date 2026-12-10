import { formatDuration, nudge, SCRUB_HELD_STEP, SCRUB_SETTLE_MS, SCRUB_STEP } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'

type Props = {
  position: number
  duration: number
  /** Loaded parts of the file, as fractions of its duration. */
  buffered: { start: number; end: number }[]
  onSeek: (seconds: number) => void
}

/** Half the time bubble's width at most, so it stays over the bar at either end. */
const TIP_HALF = 40

/** The position slider: what is loaded behind the handle, and the time under the pointer or at the handle while focused. */
export default function Scrubber({ position, duration, buffered, onSeek }: Props) {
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
  const tip = hover ?? (focused || scrubbing != null ? value : null)

  return (
    <div className="relative flex h-6 items-center">
      <div className="pointer-events-none absolute inset-x-0 h-1 overflow-hidden rounded-full bg-white/20">
        {buffered.map((range) => (
          <div key={range.start} className="absolute inset-y-0 bg-white/35" style={{ left: `${range.start * 100}%`, width: `${(range.end - range.start) * 100}%` }} />
        ))}
        <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${fraction(value) * 100}%` }} />
      </div>
      {tip != null && duration > 0 && (
        <span
          className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2 rounded-md bg-black/85 px-2 py-1 text-sm tabular-nums"
          style={{ left: `clamp(${TIP_HALF}px, ${fraction(tip) * 100}%, calc(100% - ${TIP_HALF}px))` }}
          aria-hidden="true"
          data-testid="scrub-tip"
        >
          {formatDuration(tip)}
        </span>
      )}
      <input
        type="range"
        min="0"
        max={duration || 0}
        step="1"
        value={value}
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
