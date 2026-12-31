import { linePoints, type LineWay, newSpectrum, spectrumRests, stepSpectrum } from '@lithium/core'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import Scrubber from '@/components/player/Scrubber'
import { useHearing } from '@/hooks/useHearing'
import type { Glide } from '@/hooks/useTrackGlide'
import { coverGlow } from '@/lib/coverGlow'

type Props = {
  position: number
  duration: number
  buffered: { start: number; end: number }[]
  onSeek: (seconds: number) => void
  playing: boolean
  /** The song's element, played here; null: another app plays it. */
  audio?: HTMLMediaElement | null
  /** What tells one song from the next: its sound is listened to anew. */
  song?: string | number
  glide?: Glide
  /** The room the line has: the cover's square. */
  room: RefObject<HTMLElement | null>
  /** Something else is there (the lyrics): only the seekbar's part shows. */
  taken: boolean
}

/** Half the handle: its middle never reaches the bar's ends. */
const HANDLE = 8
/** The room around the line, for its halo. */
const AROUND = 40
/** How far out of an upright phone's screen it turns back: its halo and its strands with it. */
const OUT = 56
/** The halo: ever wider and fainter strokes, no blur (WebKit and TVs redraw one too slowly). */
const HALO = Array.from({ length: 16 }, (_, i) => [64 - 3.7 * i, 0.004 + 0.05 * (i / 15) ** 1.6] as const)

/**
 * The seekbar of the full player's "Audio spectrum": its line goes on past its left end to the screen's
 * edge, where it bends with the music (core `spectrum.ts`). On an upright phone it leaves the screen
 * there and comes back in above. One canvas draws it, and the bar's played part, in the accent. Only
 * the seekbar answers to anything. Frames run only while something moves; under reduced motion it's a still, straight line.
 */
export default function SpectrumLine({ position, duration, buffered, onSeek, playing, audio, song, glide, room, taken }: Props) {
  const glow = coverGlow.use()
  const bar = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef(0)
  /** Draws for a moment more: something it doesn't follow by itself changed. */
  const wake = useRef(() => {})
  /** Draws at once. */
  const redraw = useRef(() => {})
  const now = useRef({ playing, glow })
  now.current = { playing, glow }
  const hearing = useHearing(audio, playing, song)

  useEffect(() => {
    const element = canvas.current
    const pen = element?.getContext('2d')
    const sheet = bar.current?.closest<HTMLElement>('[role="dialog"]')
    if (!element || !pen || !sheet) return
    const color = getComputedStyle(element)
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    // A TV's processor is slow: one dot a pixel, 30 frames a second.
    const tv = document.documentElement.classList.contains('tv')
    let spectrum = newSpectrum()
    let current = 0
    let way: LineWay | null = null
    let size = { width: 0, height: 0 }

    /** Where everything is, in the canvas's own pixels. */
    const place = () => {
      const [box, line] = [sheet.getBoundingClientRect(), bar.current!.getBoundingClientRect()]
      const square = taken ? undefined : room.current?.getBoundingClientRect()
      const middle = line.top + line.height / 2
      const above = square && square.bottom <= line.top
      // Over the names, a little under the middle of what's left up to the screen's top, as it rises from there; no higher than its room.
      const over = above ? box.top + (square.bottom - box.top) * 0.62 : middle
      const high = !square ? 0 : above ? Math.max(0, Math.min(over - square.top, 200)) : Math.min(box.height * 0.28, 220)
      const top = over - high - AROUND
      size = { width: above ? box.width : Math.min(box.width, line.right - box.left + AROUND), height: middle + AROUND - top }
      element.style.left = `${box.left - line.left}px`
      element.style.top = `${top - line.top}px`
      element.style.width = `${size.width}px`
      element.style.height = `${size.height}px`
      const sharp = tv ? 1 : Math.min(devicePixelRatio, 2)
      element.width = Math.round(size.width * sharp)
      element.height = Math.round(size.height * sharp)
      pen.setTransform(sharp, 0, 0, sharp, 0, 0)
      const join = line.left - box.left
      way = { y: middle - top, start: above ? size.width : square ? 0 : join, join, handle: join, high, over: above ? { top: AROUND + high, left: -OUT } : undefined }
    }

    const trace = (points: number[], width: number, alpha: number, paint?: string) => {
      pen.beginPath()
      pen.moveTo(points[0]!, points[1]!)
      for (let i = 2; i < points.length; i += 2) pen.lineTo(points[i]!, points[i + 1]!)
      if (paint) pen.strokeStyle = paint
      pen.lineWidth = width
      pen.globalAlpha = alpha
      pen.stroke()
    }
    const draw = () => {
      if (!way) return
      const width = bar.current!.clientWidth
      way.handle = way.join + HANDLE + (width - 2 * HANDLE) * handle.current
      pen.clearRect(0, 0, size.width, size.height)
      pen.lineJoin = pen.lineCap = 'round'
      pen.strokeStyle = color.color
      if (!now.current.glow) return trace(linePoints(way, spectrum, null), 4, 1)
      const main = linePoints(way, spectrum, { seed: 1, push: current })
      const smooth = linePoints(way, spectrum, null)
      for (const [width, alpha] of HALO) trace(smooth, width, alpha)
      // Two more strands around it, thinner, and the white heat in its middle.
      if (current > 0.01) for (const seed of [2, 3]) trace(linePoints(way, spectrum, { seed, push: 1.6 * current }), 1.3, 0.6 * current)
      trace(main, 3, 1)
      trace(main, 1.2, 0.75, '#fff')
    }

    redraw.current = draw

    let frame = 0
    let last = 0
    let until = 0
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick)
      const dt = (time - last) / 1000
      if (tv && dt < 0.03) return
      last = time
      const { playing, glow } = now.current
      const moves = playing && !still.matches
      if (still.matches) {
        spectrum = newSpectrum()
        current = 0
      } else {
        spectrum = stepSpectrum(spectrum, moves ? (hearing.current?.bands() ?? null) : null, Math.min(dt, 0.1), moves)
        current += ((moves && glow ? 1 : 0) - current) * (1 - Math.exp(-Math.min(dt, 0.1) / 0.15))
      }
      draw()
      if (!moves && spectrumRests(spectrum) && current < 0.01 && time > until) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    }
    wake.current = () => {
      until = performance.now() + 700
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    const resized = () => {
      place()
      draw()
      wake.current()
    }
    const sizes = new ResizeObserver(resized)
    for (const each of [sheet, bar.current!, room.current]) if (each) sizes.observe(each)
    // The colours of another song, or of its page, once they're known.
    const colors = new MutationObserver(() => wake.current())
    colors.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    still.addEventListener('change', wake.current)
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      colors.disconnect()
      still.removeEventListener('change', wake.current)
      wake.current = redraw.current = () => {}
    }
  }, [room, taken])

  // Played, paused, "Glow", another song.
  useLayoutEffect(() => wake.current(), [playing, glow, song])
  const onHandle = useCallback((fraction: number) => {
    handle.current = fraction
    // In the frame the handle moves in: a frame late, the line would come apart from it on its way to another song.
    redraw.current()
    wake.current()
  }, [])
  return (
    <div ref={bar} className="relative">
      <canvas ref={canvas} data-spectrum={glow ? 'glow' : ''} aria-hidden className="pointer-events-none absolute max-w-none text-primary" />
      <Scrubber position={position} duration={duration} buffered={buffered} onSeek={onSeek} onHandle={onHandle} glide={glide} />
    </div>
  )
}
