import { formatDuration } from '@lithium/core'
import { useEffect, useState } from 'react'
import { useImageSrc } from '@/lib/image'
import { type ThumbnailLayout, tileAt } from '@/lib/playerTime'
import { api } from '@/lib/servers'
import { isTv } from '@/lib/tv'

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
  const value = scrubbing ?? position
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
        aria-keyshortcuts={isTv() ? 'Enter' : undefined}
        aria-description={isTv() ? 'Press OK to seek' : undefined}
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
        ref={(input) => {
          if (!input) return
          input.onchange = () => {
            onSeek(Number(input.value))
            // After React's own handler: WebKit sends a click as `change` alone, which React
            // also reports as an edit and would set the scrubbing value again, freezing the bar.
            setTimeout(() => setScrubbing(null))
          }
        }}
      />
    </div>
  )
}
