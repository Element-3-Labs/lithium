import { formatDuration } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { useImageSrc } from '@/lib/image'
import { type ThumbnailLayout, tileAt } from '@/lib/playerTime'
import { api } from '@/lib/servers'

type Props = {
  position: number
  duration: number
  /** Loaded parts of the file, as fractions of its duration. */
  buffered: { start: number; end: number }[]
  onSeek: (seconds: number) => void
  /** The file whose preview thumbnails to show, and its server. */
  fileId?: number
  server?: string
}

/** Seconds one arrow press moves the handle while adjusting; held down, it moves faster. */
const KEY_STEP = 10
const HELD_STEP = 30
/** Quiet time after the last arrow before the new position is applied (OK applies it at once). */
const SETTLE_MS = 800

/** Width of the preview frame in CSS pixels. */
const PREVIEW = 192

/** The file's thumbnail layout; asks again every 30 s while the server is still making them. */
function useThumbnails(fileId: number | undefined, server: string | undefined): ThumbnailLayout | null {
  const [layout, setLayout] = useState<ThumbnailLayout | null>(null)
  useEffect(() => {
    setLayout(null)
    if (fileId == null) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async (tries: number) => {
      const { data } = await api(server)
        .GET('/api/v1/files/{id}/thumbnails', { params: { path: { id: fileId } } })
        .catch(() => ({ data: undefined }))
      if (!live) return
      if (data) setLayout(data)
      else if (tries > 1) timer = setTimeout(() => void load(tries - 1), 30_000)
    }
    void load(10)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [fileId, server])
  return layout
}

/** The frame for `seconds`: a window onto its tile of the sheet. */
function Preview({ layout, seconds, server }: { layout: ThumbnailLayout; seconds: number; server?: string }) {
  const tile = tileAt(layout, seconds)
  const src = useImageSrc(tile?.sheet, server)
  if (!tile || !src || !layout.width) return null
  const scale = PREVIEW / layout.width
  return (
    <div
      className="mb-1 rounded-sm bg-black bg-no-repeat"
      style={{
        width: PREVIEW,
        height: Math.round(layout.height * scale),
        backgroundImage: `url("${src}")`,
        backgroundSize: `${layout.columns * PREVIEW}px ${layout.rows * layout.height * scale}px`,
        backgroundPosition: `${-tile.column * PREVIEW}px ${-tile.row * layout.height * scale}px`,
      }}
    />
  )
}

/** The position slider: what is loaded behind the handle, and the time under the pointer or at the handle while focused. */
export default function Scrubber({ position, duration, buffered, onSeek, fileId, server }: Props) {
  const thumbnails = useThumbnails(fileId, server)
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
          className="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center rounded-md bg-black/85 p-1 text-sm tabular-nums"
          style={{ left: `clamp(${PREVIEW / 2 + 4}px, ${fraction(tip) * 100}%, calc(100% - ${PREVIEW / 2 + 4}px))` }}
          aria-hidden="true"
          data-testid="scrub-tip"
        >
          {thumbnails && <Preview layout={thumbnails} seconds={tip} server={server} />}
          <span className="px-1">{formatDuration(tip)}</span>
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
          const step = (event.repeat ? HELD_STEP : KEY_STEP) * (event.key === 'ArrowLeft' ? -1 : 1)
          const next = Math.min(duration, Math.max(0, (target.current ?? position) + step))
          target.current = next
          setScrubbing(next)
          clearTimeout(settle.current)
          settle.current = setTimeout(() => finishRef.current(true), SETTLE_MS)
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
