import type { Schemas } from '@lithium/api-client'
import { type Cage, cageAt, driftStart, type Drum, lightAt, lightPush, LITHIUM_MARK, markSize, smokeColors, stepCage, unwrap } from '@lithium/core'
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import light from '@/assets/no-cover/light.webp'
import mark from '@/assets/no-cover/mark.webp'
import body from '@/assets/no-cover/smoke.webp'
import { ServerImg } from '@/lib/image'
import { listenDrums } from '@/lib/listenDrums'
import { logoReacts } from '@/lib/membrane'
import { api } from '@/lib/servers'
import { isTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

/** The app's own colours, which music without a cover plays in when the logo is Lithium's (styles.css's initial ones). */
export const OWN_COLORS = { background: '#101114', accent: '#e5a00d', text: '#1a1300' }

/** Tells the smoke of the player around it that the mark hit a wall: where (in the window), which way it was going (a direction of length 1), how fast (pixels a second), and the drum that threw it. */
const HIT = 'no-cover-hit'
interface Hit extends Drum {
  x: number
  y: number
  dx: number
  dy: number
  speed: number
}

/** How much of its square the mark takes. */
type Size = { across: number; down: number }

/** The mark, `size` of its `screen`, has just hit a wall. */
function hit(screen: HTMLElement, { x, y, way, drum }: Cage, size: Size) {
  const box = screen.getBoundingClientRect()
  // Half of the room it has, and of itself.
  const [roomX, roomY] = [(box.width * (1 - size.across)) / 2, (box.height * (1 - size.down)) / 2]
  const point = (place: number, room: number, whole: number) => whole / 2 + (Math.abs(place) === 1 ? (place * whole) / 2 : place * room)
  const [goX, goY] = [way.x * roomX, way.y * roomY]
  const speed = Math.hypot(goX, goY) || 1
  const detail: Hit = { ...drum, x: box.left + point(x, roomX, box.width), y: box.top + point(y, roomY, box.height), dx: goX / speed, dy: goY / speed, speed }
  screen.dispatchEvent(new CustomEvent(HIT, { bubbles: true, detail }))
}

type Logo = Schemas['PlayerLogo']

/** Each server's own logo, as it was last seen: shown at once the next time. */
const logos = new Map<string, Logo | null>()
/** The ones being asked for: several covers ask at once. */
const asking = new Map<string, Promise<void>>()

function ask(server: string | undefined) {
  const key = server ?? ''
  const asked =
    asking.get(key) ??
    unwrap(api(server).GET('/api/v1/player/logo'))
      // An older server, or one that can't be reached: what it had, else Lithium's.
      .then((logo) => logo ?? null, () => logos.get(key) ?? null)
      .then((logo) => (logos.set(key, logo), void asking.delete(key)))
  asking.set(key, asked)
  return asked
}

/** The logo `server` has for music without a cover; null: Lithium's. Undefined until known. */
export function usePlayerLogo(server: string | undefined): Logo | null | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    let live = true
    void ask(server).then(() => live && redraw((n) => n + 1))
    return () => void (live = false)
  }, [server])
  return logos.get(server ?? '')
}

/** The Lithium mark, or the server's own logo: its picture, which fills what it's in, and how much of a square that takes. */
export function useMark(server: string | undefined) {
  const logo = usePlayerLogo(server)
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const picture = own ? <ServerImg server={server} src={own.url} alt="" draggable={false} onFail={() => setBroken(own.url)} className="relative size-full object-fill" /> : logo !== undefined && <img src={mark} alt="" draggable={false} className="relative size-full object-fill" />
  return { size: markSize(own ?? LITHIUM_MARK), picture, colors: own?.colors }
}

/**
 * In a missing cover's place: the Lithium mark, or the server's own logo, held in its square as in a cage,
 * seen through to the smoke, which it tells each wall it hits. It moves while `playing`, from the place `start` (the song's title) gives, `position` seconds in.
 */
export function CagedMark({ start, server, playing, position, audio, onReady }: { start: string; server?: string; playing: boolean; position: number; /** The song, when its bass can be heard: "React to the music" throws the mark at the walls on the drums. */ audio?: HTMLMediaElement | null; onReady?: () => void }) {
  // Each render, as a picture does (NowPlaying's Picture): nothing to load.
  useLayoutEffect(() => onReady?.())
  const screen = useRef<HTMLDivElement>(null)
  const mover = useRef<HTMLDivElement>(null)
  const { size, picture } = useMark(server)
  useCage(screen, mover, size, () => driftStart(start) + position, audio, playing, start)
  return (
    <div ref={screen} data-no-cover={playing ? 'playing' : 'still'} aria-hidden className="absolute inset-0">
      <div ref={mover} data-mark="" className={cn('absolute top-0 left-0', playing && 'will-change-transform')} style={{ width: `${size.across * 100}%`, height: `${size.down * 100}%` }}>
        {picture}
        {/* A TV is too slow for as many layers. */}
        {playing && audio && !isTv() && (
          <div className="mark-trail">
            {Array.from({ length: 14 }, (_, n) => <i key={n} />)}
          </div>
        )}
      </div>
    </div>
  )
}

/** How long a camera would have let light in (s), the longest trail (px), and from how long on there's one: shorter, it wouldn't show. */
const SHUTTER = { open: 0.024, most: 40, least: 3 }
/**
 * Blurs the mark along the way it has just come (`dx`, `dy`: px a second), as on a film: its copies, spread
 * over that way, add up to their mean (`.mark-trail`). Nothing is blurred by a filter, too slow at every frame. Slow, it's the mark alone.
 */
function smear(mover: HTMLElement | null, dx: number, dy: number) {
  const trail = mover?.querySelector<HTMLElement>('.mark-trail')
  const picture = mover?.querySelector('img')
  if (!trail || !picture) return
  const long = Math.hypot(dx, dy) * SHUTTER.open
  const on = long >= SHUTTER.least && picture.complete
  mover!.toggleAttribute('data-quick', on)
  if (!on) return
  const reach = SHUTTER.open * Math.min(1, SHUTTER.most / long)
  const image = `url("${picture.currentSrc}")`
  if (trail.dataset.of !== image) {
    trail.dataset.of = image
    for (const copy of trail.children) (copy as HTMLElement).style.backgroundImage = image
  }
  ;[...trail.children].forEach((copy, i, all) => ((copy as HTMLElement).style.transform = `translate(${(-dx * reach * i) / (all.length - 1)}px, ${(-dy * reach * i) / (all.length - 1)}px)`))
}

/**
 * Moves the mark (`mover`) in its cage (`screen`), a transform a frame. With "React to the music", every drum
 * of `audio` throws it at a wall (bass drums, and snares not in a quick run). The song is read ahead for
 * them; where it can't be, they're learned as it plays. Without drums it drifts about the middle, where it
 * rests under reduced motion.
 */
function useCage(screen: RefObject<HTMLElement | null>, mover: RefObject<HTMLElement | null>, { across, down }: Size, drift: () => number, audio: HTMLMediaElement | null | undefined, playing: boolean, song: string) {
  const reacts = logoReacts.use() && !!audio
  // Where it is, kept from one song to the next.
  const cage = useRef<Cage>(null)
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    cage.current ??= cageAt(drift())
    const draw = ({ x, y }: { x: number; y: number }) => {
      // Of its own size, which it takes `across` and `down` of the square with.
      const part = (place: number, taken: number) => ((1 + place) / 2) * (1 / taken - 1) * 100
      if (mover.current) mover.current.style.transform = `translate(${part(x, across)}%, ${part(y, down)}%)`
    }
    let halt: (() => void) | undefined
    const run = () => {
      cage.current = { ...cage.current!, from: -1 }
      const drums = reacts ? listenDrums(audio!) : null
      let last = performance.now() / 1000
      let frame = requestAnimationFrame(function tick(time) {
        frame = requestAnimationFrame(tick)
        const now = time / 1000
        const dt = Math.min(Math.max(now - last, 0), 0.1)
        last = now
        const { beat, place, jumped } = drums?.at(now, dt) ?? { beat: null, place: now, jumped: false }
        const before = cage.current!
        const then = (cage.current = stepCage(jumped ? { ...before, from: -1 } : before, beat, place, dt))
        draw(then)
        const box = screen.current
        if (box && dt) smear(mover.current, ((then.x - before.x) * (1 - across) * box.clientWidth) / 2 / dt, ((then.y - before.y) * (1 - down) * box.clientHeight) / 2 / dt)
        if (screen.current && then.hits > before.hits) hit(screen.current, then, { across, down })
      })
      halt = () => {
        cancelAnimationFrame(frame)
        smear(mover.current, 0, 0)
        drums?.stop()
      }
    }
    // Under reduced motion nothing runs, nor is the song read.
    const start = () => {
      halt?.()
      halt = undefined
      draw(still.matches ? { x: 0, y: 0 } : cage.current!)
      if (playing && !still.matches) run()
    }
    start()
    still.addEventListener('change', start)
    return () => {
      halt?.()
      still.removeEventListener('change', start)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `drift` is where it starts, once
  }, [screen, mover, across, down, audio, reacts, playing, song])
}

/** The picture as a stencil for the element's colour; prefixed too, for the web views of older TVs. */
const cutTo = (picture: string): CSSProperties => ({ maskImage: `url(${picture})`, WebkitMaskImage: `url(${picture})` })

/**
 * Behind music without a cover: soft smoke in the logo's colours, two still pictures sliding over each
 * other (nothing is blurred or drawn as it moves, for TVs). Each time the mark hits a wall, a soft light
 * leaves that point the way the mark was going, as strong as the song is there.
 */
export function Smoke({ server, playing, role, onReady }: { server?: string; playing: boolean; role?: 'in' | 'out' | 'hidden'; onReady?: () => void }) {
  const smoke = useRef<HTMLDivElement>(null)
  const colors = smokeColors(usePlayerLogo(server)?.colors)
  useLayoutEffect(() => onReady?.())
  useEffect(() => {
    let turn = 0
    let before = -Infinity
    const flash = (event: Event) => {
      const { x, y, dx, dy, speed, ...drum } = (event as CustomEvent<Hit>).detail
      // Quick drums: three full lights a second at most, more could harm people sensitive to flashes. A soft one for those between.
      if (event.timeStamp - before < 334) drum.power = 0
      // The one lit the longest ago: on the drums, several fade at once.
      const spots = smoke.current?.querySelectorAll<HTMLElement>('[data-flash]')
      const spot = spots?.[turn++ % spots.length]
      if (!smoke.current || !spot?.animate) return
      for (const old of spot.getAnimations()) old.cancel()
      spot.dataset.flash = 'lit'
      const box = smoke.current.getBoundingClientRect()
      spot.style.left = `${x - box.left}px`
      spot.style.top = `${y - box.top}px`
      if (drum.power) before = event.timeStamp
      const push = lightPush(drum)
      const [size, bright, life] = [push.size, 0.09 * push.bright, 2.4 * push.time]
      // It goes on the way the mark was going and as fast, slowing down, as it swells and fades.
      const most = 0.8 * spot.offsetWidth
      const at = (part: number, opacity: number): Keyframe => {
        const far = lightAt(speed, life, most, part * life)
        return { offset: part, opacity, transform: `translate(${dx * far}px, ${dy * far}px) scale(${size * (0.95 + 0.35 * part)})` }
      }
      const { rise } = push
      const frames = [at(0, 0), at(rise / 2, bright / 2), at(rise, bright)]
      // The way slows down in a curve: a few places on it are enough.
      for (const part of [0.1, 0.2, 0.3, 0.4, 0.5, 0.65, 0.8]) if (part > rise + 0.02) frames.push(at(part, bright * (part < 0.5 ? 1 - (0.6 * (part - rise)) / (0.5 - rise) : 0.8 * (1 - part))))
      spot.animate([...frames, at(1, 0)], { duration: life * 1000 })
    }
    document.addEventListener(HIT, flash)
    return () => document.removeEventListener(HIT, flash)
  }, [])
  return (
    <div ref={smoke} data-smoke={playing ? 'playing' : 'still'} aria-hidden className={cn('smoke', role === 'in' && 'smoke-in', role === 'out' && 'smoke-out', role === 'hidden' && 'opacity-0')} style={{ '--smoke-ground': colors.ground, '--smoke-body': colors.smoke, '--smoke-light': colors.light } as CSSProperties}>
      <div className="smoke-body" style={cutTo(body)} />
      <div className="smoke-light" style={cutTo(light)} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
        <div key={n} data-flash="" className="smoke-flash" />
      ))}
      <div className="grain smoke-grain" />
    </div>
  )
}
