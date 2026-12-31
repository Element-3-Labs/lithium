import { smokeColors, VINYL_LABEL, VINYL_SPIN_UP, VINYL_TURN } from '@lithium/core'
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { useMark } from '@/components/player/NoCover'

/** Turns an element with the record while `playing`: it gathers speed and slows down. Stopped, nothing runs; under reduced motion it never turns. */
function useTurn(playing: boolean) {
  const element = useRef<HTMLDivElement>(null)
  const turning = useRef<Animation>(null)
  useEffect(() => {
    const animation = element.current!.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: VINYL_TURN, iterations: Infinity })
    animation.pause()
    turning.current = animation
    return () => animation.cancel()
  }, [])
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    const change = () => {
      cancelAnimationFrame(frame)
      const animation = turning.current!
      if (still.matches) return animation.pause()
      let speed = animation.playState === 'running' ? animation.playbackRate : 0
      if (!speed && !playing) return
      let last = performance.now()
      const tick = (now: number) => {
        const step = Math.max(0, now - last) / VINYL_SPIN_UP
        last = now
        speed = playing ? Math.min(1, speed + step) : speed - step
        if (speed <= 0 && !playing) return animation.pause()
        animation.playbackRate = Math.max(speed, 0.01)
        if (animation.playState !== 'running') animation.play()
        if (speed !== 1 || !playing) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    change()
    still.addEventListener('change', change)
    return () => {
      cancelAnimationFrame(frame)
      still.removeEventListener('change', change)
    }
  }, [playing])
  return element
}

type Props = {
  /** The light on the grooves. */
  light: string
  playing: boolean
  /** The cover's square, which the record is centred on; `taken`: the lyrics are in it, another element. */
  room: RefObject<HTMLElement | null>
  taken: boolean
}

/**
 * Behind the whole full player, for "Vinyl": a record larger than the screen, centred on the cover, its label
 * (`VinylLabel`, in the cover's square). Its grooves look the same at every angle: only the light on them,
 * and the dust, turn.
 */
export default function Vinyl({ light, playing, room, taken }: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const turning = useTurn(playing)
  const dust = useTurn(playing)
  useLayoutEffect(() => {
    const element = holder.current!
    const place = () => {
      const [whole, square] = [element.getBoundingClientRect(), room.current?.getBoundingClientRect()]
      if (!whole.width || !square?.width) return
      const [x, y] = [square.left + square.width / 2 - whole.left, square.top + square.height / 2 - whole.top]
      element.style.setProperty('--x', `${x}px`)
      element.style.setProperty('--y', `${y}px`)
      element.style.setProperty('--r', `${(square.width * VINYL_LABEL) / 2}px`)
      // The light reaches the farthest corner as it turns.
      element.style.setProperty('--reach', String(Math.hypot(Math.max(x, whole.width - x), Math.max(y, whole.height - y)) / 256))
    }
    const sizes = new ResizeObserver(place)
    for (const each of [element, room.current]) if (each) sizes.observe(each)
    const sheet = element.closest<HTMLElement>('[role="dialog"]')
    sheet?.addEventListener('scroll', place, { passive: true })
    place()
    return () => {
      sizes.disconnect()
      sheet?.removeEventListener('scroll', place)
    }
  }, [room, taken])
  return (
    <div ref={holder} data-vinyl={playing ? 'playing' : 'still'} aria-hidden className="vinyl" style={{ '--vinyl-light': light } as CSSProperties}>
      <div className="vinyl-light" />
      <div className="vinyl-light">
        <div ref={turning} className="vinyl-glint" />
      </div>
      <div className="vinyl-dust">
        <div ref={dust} />
      </div>
      <div className="vinyl-grooves" />
    </div>
  )
}

/** The record's label, in the cover's square: the cover (`children`), or without one the logo on a plain ground. It turns with the record. */
export function VinylLabel({ server, playing, onReady, children }: { server?: string; playing: boolean; /** Nothing to load: a label without a cover. */ onReady?: () => void; children: ReactNode }) {
  // Each render, as a picture does (NowPlaying's Picture).
  useLayoutEffect(() => onReady?.())
  const turning = useTurn(playing)
  const { size, picture, colors } = useMark(server)
  return (
    <div className="vinyl-label" style={{ inset: `${((1 - VINYL_LABEL) / 2) * 100}%`, background: children ? undefined : smokeColors(colors).smoke }}>
      <div ref={turning} data-label className="absolute inset-0 grid place-items-center overflow-hidden rounded-full">
        {children ?? <div className="grid" style={{ width: `${size.across * 100}%`, height: `${size.down * 100}%` }}>{picture}</div>}
      </div>
    </div>
  )
}
