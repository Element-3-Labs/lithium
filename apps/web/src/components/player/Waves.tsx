import { newSpectrum, newWaves, spectrumRests, stepSpectrum, stepWaves, type WaveColors, wavesRest } from '@lithium/core'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { useHearing } from '@/hooks/useHearing'
import { noWaves } from '@/lib/canDrawWaves'
import { wavesScene } from '@/lib/wavesScene'

type Props = {
  colors: WaveColors
  playing: boolean
  /** The song's element, played here; null: another app plays it, and the sea is calm. */
  audio?: HTMLMediaElement | null
  /** What tells one song from the next: its sound is listened to anew. */
  song?: string | number
  /** The names and controls, read over it: the sea is darker there. */
  text: RefObject<HTMLElement | null>
  /** They're hidden: nothing to be darker for. */
  bare: boolean
  /** It can't be drawn here. */
  onFail: () => void
}

/**
 * Behind the whole full player, for "Waves": a flight over a sea of dots which follows the music (core
 * `waves.ts`, drawn by `lib/wavesScene.ts`). From song to song it's the same flight, in the next one's
 * colours. Paused, it comes to rest, then no frame runs; under reduced motion it's a still picture.
 */
export default function Waves({ colors, playing, audio, song, text, bare, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const hearing = useHearing(audio, playing, song)
  const scene = useRef<ReturnType<typeof wavesScene>>(null)
  /** Draws until it rests: something it doesn't follow by itself changed. */
  const wake = useRef(() => {})
  const now = useRef({ colors, playing, bare, onFail })
  now.current = { colors, playing, bare, onFail }

  useEffect(() => {
    // One canvas a drawing: a context given back can't be had again.
    const surface = document.createElement('canvas')
    surface.className = 'absolute inset-0 size-full'
    holder.current!.append(surface)
    const tv = document.documentElement.classList.contains('tv')
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const fail = () => {
      noWaves()
      now.current.onFail()
    }
    try {
      scene.current = wavesScene(surface, tv)
    } catch {
      surface.remove()
      return fail()
    }
    surface.addEventListener('webglcontextlost', fail)
    const drawn = scene.current
    drawn.color(now.current.colors, true)
    drawn.bare(now.current.bare, true)
    let spectrum = newSpectrum()
    const waves = newWaves()
    let frame = 0
    let last = 0
    /** One picture, `dt` seconds after the last; whether anything still moves. */
    const draw = (dt: number) => {
      const plays = now.current.playing && !still.matches
      if (dt) {
        spectrum = stepSpectrum(spectrum, plays ? (hearing.current?.bands() ?? null) : null, dt, plays)
        stepWaves(waves, spectrum.heights, dt, plays)
      }
      const turns = drawn.draw(waves, dt)
      return plays || turns || !wavesRest(waves) || !spectrumRests(spectrum)
    }
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick)
      const dt = (time - last) / 1000
      // A TV's processor is slow: 30 frames a second. Elsewhere 60, on faster screens too.
      if (dt < (tv ? 0.03 : 0.0135)) return
      last = time
      if (!draw(Math.min(dt, 0.1))) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    }
    wake.current = () => {
      if (still.matches) {
        cancelAnimationFrame(frame)
        frame = 0
        drawn.color(now.current.colors, true)
        drawn.bare(now.current.bare, true)
        draw(0)
      } else if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      }
    }
    const sheet = holder.current!.closest<HTMLElement>('[role="dialog"]')
    let size = ''
    const place = () => {
      const [whole, words] = [holder.current!.getBoundingClientRect(), text.current?.getBoundingClientRect()]
      if (!whole.width || !whole.height) return
      const next = `${whole.width} ${whole.height} ${devicePixelRatio}`
      if (next !== size) drawn.size(whole.width, whole.height)
      size = next
      if (words) drawn.behind({ left: words.left - whole.left, top: words.top - whole.top, width: words.width, height: words.height })
      // At once: a canvas of a new size is empty.
      draw(0)
      wake.current()
    }
    const sizes = new ResizeObserver(place)
    for (const each of [holder.current, text.current]) if (each) sizes.observe(each)
    sheet?.addEventListener('scroll', place, { passive: true })
    still.addEventListener('change', wake.current)
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      sheet?.removeEventListener('scroll', place)
      still.removeEventListener('change', wake.current)
      surface.removeEventListener('webglcontextlost', fail)
      wake.current = () => {}
      scene.current = null
      drawn.end()
      surface.remove()
    }
  }, [hearing, text])

  const { near, crest, far, sky } = colors
  useLayoutEffect(() => {
    scene.current?.color(now.current.colors, false)
    scene.current?.bare(bare, false)
    wake.current()
  }, [near, crest, far, sky, playing, bare])

  return <div ref={holder} data-waves={playing ? 'playing' : 'still'} aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden" />
}
