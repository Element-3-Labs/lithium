import type { Schemas } from '@lithium/api-client'
import { type Beat, BOUNCE, type Bounce, bounceAt, bounceStart, bounceToBeat, createBeatFinder, lightAt, lightPush, LITHIUM_MARK, markSize, smokeColors, unwrap, USUAL } from '@lithium/core'
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import light from '@/assets/no-cover/light.webp'
import mark from '@/assets/no-cover/mark.webp'
import body from '@/assets/no-cover/smoke.webp'
import { ServerImg } from '@/lib/image'
import { hearBass, membrane } from '@/lib/membrane'
import { api } from '@/lib/servers'
import { readAhead, songDrums } from '@/lib/songDrums'
import { cn } from '@/lib/utils'

/** The app's own colours, which music without a cover plays in when the logo is Lithium's (styles.css's initial ones). */
export const OWN_COLORS = { background: '#101114', accent: '#e5a00d', text: '#1a1300' }

/** Tells the smoke of the player around it that the mark touched a side, or a corner: where (in the window), and which way it was going (a direction of length 1). */
const HIT = 'no-cover-hit'
interface Hit {
  way: 'x' | 'y' | 'corner'
  x: number
  y: number
  dx: number
  dy: number
  /** How fast it was going, in pixels a second. */
  speed: number
  /** The same against its own speed, how hard the drum hit and whether it was a snare (core `Bounce`). */
  pace: number
  power: number
  snare: boolean | null
}

/** The mark, `size` of its `screen`, touched a side on its way across (`x`) or down (`y`), `elapsed` seconds into its path. All from that time: exact, however late the browser says it. */
function hit(screen: HTMLElement, way: 'x' | 'y', elapsed: number, size: { across: number; down: number }, { pace, power, snare }: Pick<Hit, 'pace' | 'power' | 'snare'>) {
  const at = Math.round(elapsed / BOUNCE[way]) * BOUNCE[way]
  const corner = Math.abs(at / BOUNCE.corner - Math.round(at / BOUNCE.corner)) < 1e-6
  // Both ways turn there: one flash for the two.
  if (corner && way === 'y') return
  const box = screen.getBoundingClientRect()
  const along = (each: number, part: number, touches: boolean) => {
    const place = bounceAt(at, each)
    return touches ? Math.round(place) : place * (1 - part) + part / 2
  }
  // Its even turns go right or down; the turn just before is the way it was going.
  const going = (each: number, room: number) => ((Math.floor((at - 0.01) / each) % 2 ? -1 : 1) * room) / each
  const [goX, goY] = [going(BOUNCE.x, box.width * (1 - size.across)), going(BOUNCE.y, box.height * (1 - size.down))]
  const speed = Math.hypot(goX, goY) || 1
  const detail: Hit = {
    way: corner ? 'corner' : way,
    x: box.left + box.width * along(BOUNCE.x, size.across, way === 'x'),
    y: box.top + box.height * along(BOUNCE.y, size.down, way === 'y' || corner),
    dx: goX / speed,
    dy: goY / speed,
    speed: speed * pace,
    pace,
    power,
    snare,
  }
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

/**
 * In a missing cover's place: the Lithium mark, or the server's own logo, bounces in its square, seen
 * through to the smoke, which it tells each side it touches. All of it CSS (styles.css), on one clock: it moves while `playing`, from the place `start` (the song's title) gives, `position` seconds in.
 */
export function BouncingMark({ start, server, playing, position, audio, onReady }: { start: string; server?: string; playing: boolean; position: number; /** The song, when its bass can be heard: "React to the music" makes it bounce on the drums. */ audio?: HTMLMediaElement | null; onReady?: () => void }) {
  // Where it starts, once: from then on the animations keep the time (put back after the lyrics, about where it was).
  const [at] = useState(() => bounceStart(start) + position)
  // Each render, as a picture does (NowPlaying's Picture): nothing to load.
  useLayoutEffect(() => onReady?.())
  const screen = useRef<HTMLDivElement>(null)
  const last = useBeat(screen, at, audio, playing, start)
  const logo = usePlayerLogo(server)
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const size = markSize(own ?? LITHIUM_MARK)
  const time = { '--w': size.across, '--h': size.down, '--at': `${-at}s`, '--across': `${BOUNCE.x}s`, '--down': `${BOUNCE.y}s` } as CSSProperties
  return (
    <div ref={screen} data-no-cover={playing ? 'playing' : 'still'} aria-hidden className="bounce absolute inset-0" style={time}>
      {/* Each turn starts as it touches a side. */}
      <div className="bounce-x" onAnimationIteration={(event) => event.target === event.currentTarget && hit(event.currentTarget.parentElement!, 'x', event.elapsedTime, size, last.current)}>
        <div className="bounce-y" onAnimationIteration={(event) => hit(event.currentTarget.closest<HTMLElement>('.bounce')!, 'y', event.elapsedTime, size, last.current)}>
          <div className="bounce-mark">
            {own ? <ServerImg server={server} src={own.url} alt="" draggable={false} onFail={() => setBroken(own.url)} className="relative size-full object-fill" /> : logo !== undefined && <img src={mark} alt="" draggable={false} className="relative size-full object-fill" />}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * "React to the music": the mark touches a side at every drum of `audio` (bass drums, and snares not in a quick run), gathering speed until it hits.
 * It goes the same way as ever, `at` seconds into its path at first. Its two animations are placed at
 * each frame; without drums (a break, none known) they run by themselves, at their own speed. The song is
 * read ahead for them; where it can't be, they're learned as it plays. Gives how fast it came to the last side, and how hard that drum hit.
 */
function useBeat(screen: RefObject<HTMLElement | null>, at: number, audio: HTMLMediaElement | null | undefined, playing: boolean, song: string) {
  const on = membrane.use() && !!audio
  const hits = useRef<Pick<Hit, 'pace' | 'power' | 'snare'>>({ pace: 1, power: USUAL, snare: null })
  useEffect(() => {
    if (!on || !playing) return
    const ways = ['.bounce-x', '.bounce-y'].flatMap((way) => screen.current?.querySelector(way)?.getAnimations() ?? [])
    const hearing = ways.length ? hearBass(audio!) : null
    // Reduced motion (it doesn't move), or nothing to hear.
    if (!hearing) return
    const finder = createBeatFinder()
    /** The song's own, once read; null: it can't be. */
    let drums: Beat | null | undefined
    let live = true
    let endAhead: (() => void) | undefined
    // This song first, then the one waiting to play.
    const read = () =>
      void songDrums(audio!).then((read) => {
        if (!live) return
        drums = read
        endAhead = readAhead()
      })
    if (audio!.readyState) read()
    else audio!.addEventListener('loadedmetadata', read, { once: true })
    // Where the song is: the element says it in steps (the iPhone app's, a few times a second).
    let place = audio!.currentTime
    let said = place
    const afresh = () => {
      finder.reset()
      if (bounce) bounce.from = -1
    }
    audio!.addEventListener('seeking', afresh)
    let bounce: Bounce | null = null
    let last = 0
    const letGo = () => {
      if (bounce) for (const way of ways) way.playbackRate = 1
      bounce = null
      hits.current = { pace: 1, power: USUAL, snare: null }
    }
    let frame = requestAnimationFrame(function tick(time) {
      frame = requestAnimationFrame(tick)
      const now = time / 1000
      const dt = Math.min(Math.max(now - last, 0), 0.1)
      last = now
      const heard = audio!.currentTime
      place += dt
      if (heard !== said) place = Math.abs(heard - place) > 0.1 ? heard : place + (heard - place) * 0.1
      said = heard
      const level = drums === null ? hearing.level() : null
      if (level != null) finder.hear(level, now)
      const beat = drums ?? finder.beat()
      // No longer known: it still ends the way it's on, then goes at its own speed.
      if (!beat && !bounce?.aim) return letGo()
      if (!bounce) {
        bounce = { path: Number(ways[0]!.currentTime ?? 0) / 1000 + at, from: -1, aim: 0, pace: 1, power: USUAL, snare: null }
        // Held where it's put (its play state stays the page's).
        for (const way of ways) way.playbackRate = 0
      }
      bounce = bounceToBeat(bounce, beat ?? { bar: Infinity, kicks: [] }, drums ? place : now, dt)
      hits.current = bounce
      // A hair past the side it's on: its turn has begun.
      for (const way of ways) way.currentTime = (bounce.path - at) * 1000 + 0.01
    })
    return () => {
      live = false
      endAhead?.()
      cancelAnimationFrame(frame)
      audio!.removeEventListener('loadedmetadata', read)
      audio!.removeEventListener('seeking', afresh)
      hearing.stop()
      letGo()
    }
  }, [screen, at, audio, on, playing, song])
  return hits
}

/** The picture as a stencil for the element's colour; prefixed too, for the web views of older TVs. */
const cutTo = (picture: string): CSSProperties => ({ maskImage: `url(${picture})`, WebkitMaskImage: `url(${picture})` })

/**
 * Behind music without a cover: soft smoke in the logo's colours, two still pictures sliding over each
 * other (nothing is blurred or drawn as it moves, for TVs). Each time the mark touches a side, a soft light
 * leaves that point the way the mark was going; from a corner, a larger one.
 */
export function Smoke({ server, playing, role, onReady }: { server?: string; playing: boolean; role?: 'in' | 'out' | 'hidden'; onReady?: () => void }) {
  const smoke = useRef<HTMLDivElement>(null)
  const colors = smokeColors(usePlayerLogo(server)?.colors)
  useLayoutEffect(() => onReady?.())
  useEffect(() => {
    let turn = 0
    let before = -Infinity
    const flash = (event: Event) => {
      const { way, x, y, dx, dy, speed, ...drum } = (event as CustomEvent<Hit>).detail
      // Quick drums: three full lights a second at most, more could harm people sensitive to flashes. A soft one for those between.
      if (event.timeStamp - before < 334) drum.power = 0
      // The one lit the longest ago: on the drums, several fade at once.
      const spots = smoke.current?.querySelectorAll<HTMLElement>('[data-flash]')
      const spot = spots?.[turn++ % spots.length]
      if (!smoke.current || !spot?.animate) return
      for (const old of spot.getAnimations()) old.cancel()
      spot.dataset.flash = way
      const box = smoke.current.getBoundingClientRect()
      spot.style.left = `${x - box.left}px`
      spot.style.top = `${y - box.top}px`
      if (drum.power) before = event.timeStamp
      const push = lightPush(drum)
      const [size, bright, life] = way === 'corner' ? [1.4 * push.size, 0.11 * push.bright, 3.2 * push.time] : [push.size, 0.09 * push.bright, 2.4 * push.time]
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
