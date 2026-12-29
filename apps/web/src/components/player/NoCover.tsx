import type { Schemas } from '@lithium/api-client'
import { BOUNCE, createBeatFinder, bounceAt, bounceStart, LITHIUM_MARK, markSize, paceToBeat, smokeColors, unwrap } from '@lithium/core'
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import light from '@/assets/no-cover/light.webp'
import mark from '@/assets/no-cover/mark.webp'
import body from '@/assets/no-cover/smoke.webp'
import { ServerImg } from '@/lib/image'
import { hearBass, membrane } from '@/lib/membrane'
import { api } from '@/lib/servers'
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
}

/** The mark, `size` of its `screen`, touched a side on its way across (`x`) or down (`y`), `elapsed` seconds into its path. All from that time: exact, however late the browser says it. */
function hit(screen: HTMLElement, way: 'x' | 'y', elapsed: number, size: { across: number; down: number }) {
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
export function BouncingMark({ start, server, playing, position, audio, onReady }: { start: string; server?: string; playing: boolean; position: number; /** The song, when its bass can be heard: "React to the music" makes it bounce on the beat. */ audio?: HTMLMediaElement | null; onReady?: () => void }) {
  // Where it starts, once: from then on the animations keep the time (put back after the lyrics, about where it was).
  const [at] = useState(() => bounceStart(start) + position)
  // Each render, as a picture does (NowPlaying's Picture): nothing to load.
  useLayoutEffect(() => onReady?.())
  const screen = useRef<HTMLDivElement>(null)
  useBeat(screen, at, audio, playing, start)
  const logo = usePlayerLogo(server)
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const size = markSize(own ?? LITHIUM_MARK)
  const time = { '--w': size.across, '--h': size.down, '--at': `${-at}s`, '--across': `${BOUNCE.x}s`, '--down': `${BOUNCE.y}s` } as CSSProperties
  return (
    <div ref={screen} data-no-cover={playing ? 'playing' : 'still'} aria-hidden className="bounce absolute inset-0" style={time}>
      {/* Each turn starts as it touches a side. */}
      <div className="bounce-x" onAnimationIteration={(event) => event.target === event.currentTarget && hit(event.currentTarget.parentElement!, 'x', event.elapsedTime, size)}>
        <div className="bounce-y" onAnimationIteration={(event) => hit(event.currentTarget.closest<HTMLElement>('.bounce')!, 'y', event.elapsedTime, size)}>
          <div className="bounce-mark">
            {own ? <ServerImg server={server} src={own.url} alt="" draggable={false} onFail={() => setBroken(own.url)} className="relative size-full object-fill" /> : logo !== undefined && <img src={mark} alt="" draggable={false} className="relative size-full object-fill" />}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * "React to the music": the mark touches each side on a beat of `audio`. It goes the same way, only
 * faster or slower from one side to the next; its own speed while there's no clear beat. Its two
 * animations change pace together, from `at` seconds into the path.
 */
function useBeat(screen: RefObject<HTMLElement | null>, at: number, audio: HTMLMediaElement | null | undefined, playing: boolean, song: string) {
  const on = membrane.use() && !!audio
  useEffect(() => {
    if (!on || !playing) return
    const ways = ['.bounce-x', '.bounce-y'].flatMap((way) => screen.current?.querySelector(way)?.getAnimations() ?? [])
    const [across, down] = ways
    // Reduced motion: it doesn't move.
    if (!across || !down) return
    const hearing = hearBass(audio!)
    if (!hearing) return
    const finder = createBeatFinder()
    const afresh = () => finder.reset()
    audio!.addEventListener('seeking', afresh)
    let pace = 1
    let last = 0
    let sides = 0
    const go = (to: number) => {
      if (Math.abs(to / pace - 1) < 0.005) return
      pace = to
      for (const way of ways) way.updatePlaybackRate(to)
    }
    let frame = requestAnimationFrame(function tick(time) {
      frame = requestAnimationFrame(tick)
      const now = time / 1000
      const level = hearing.level()
      if (level != null) finder.hear(level, now)
      const path = Number(across.currentTime ?? 0) / 1000 + at
      const touched = Math.floor(path / BOUNCE.x) + Math.floor(path / BOUNCE.y)
      // At each side, and a few times on the way: the beat is known better and better.
      if (touched === sides && now - last < 0.25) return
      // Nothing but this moves one without the other, by a fraction of a frame.
      if (!across.pending && !down.pending && Math.abs(Number(across.currentTime) - Number(down.currentTime)) > 0.5) down.currentTime = across.currentTime
      go(paceToBeat(path, touched === sides ? pace : 1, finder.beat(), now))
      sides = touched
      last = now
    })
    return () => {
      cancelAnimationFrame(frame)
      audio!.removeEventListener('seeking', afresh)
      hearing.stop()
      go(1)
    }
  }, [screen, at, audio, on, playing, song])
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
    const flash = (event: Event) => {
      const { way, x, y, dx, dy } = (event as CustomEvent<Hit>).detail
      // One for each way it moves, one for corners: a hit on the side doesn't cut short the one on the top.
      const spot = smoke.current?.querySelector<HTMLElement>(`[data-flash="${way}"]`)
      if (!smoke.current || !spot?.animate) return
      for (const before of spot.getAnimations()) before.cancel()
      const box = smoke.current.getBoundingClientRect()
      spot.style.left = `${x - box.left}px`
      spot.style.top = `${y - box.top}px`
      const [size, bright, duration] = way === 'corner' ? [1.4, 0.3, 3200] : [1, 0.25, 2400]
      // It swells and fades as it goes on the way the mark was going, about a sixth of its size far.
      const far = (part: number) => `translate(${dx * part * size * 18}%, ${dy * part * size * 18}%) scale(${size * (0.4 + 0.6 * part)})`
      spot.animate([{ opacity: 0, transform: far(0) }, { opacity: bright, transform: far(0.2), offset: 0.1 }, { opacity: bright * 0.4, transform: far(0.7), offset: 0.5 }, { opacity: 0, transform: far(1) }], { duration })
    }
    document.addEventListener(HIT, flash)
    return () => document.removeEventListener(HIT, flash)
  }, [])
  return (
    <div ref={smoke} data-smoke={playing ? 'playing' : 'still'} aria-hidden className={cn('smoke', role === 'in' && 'smoke-in', role === 'out' && 'smoke-out', role === 'hidden' && 'opacity-0')} style={{ '--smoke-ground': colors.ground, '--smoke-body': colors.smoke, '--smoke-light': colors.light } as CSSProperties}>
      <div className="smoke-body" style={cutTo(body)} />
      <div className="smoke-light" style={cutTo(light)} />
      {['x', 'y', 'corner'].map((way) => (
        <div key={way} data-flash={way} className="smoke-flash" />
      ))}
      <div className="grain smoke-grain" />
    </div>
  )
}
