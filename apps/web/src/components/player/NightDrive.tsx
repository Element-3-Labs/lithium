import { type Drive, driveAt, type DriveBeat, driveBeat, type DriveColors, driveGlow, driveOn, LANE, newDrive, ROLL } from '@lithium/core'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { no3d } from '@/lib/canDraw3d'
import type { DriveScene } from '@/lib/driveScene'
import { listenDrums } from '@/lib/listenDrums'
import { openedAt } from '@/lib/nowPlaying'

/** What's drawn shows on the screen about this much later (s): it's drawn for then, so that what hits on a drum is seen with it. */
const AHEAD = 0.03

type Props = {
  /** Its road is made from it: the same one each time. */ title: string
  /** What tells one play from the next. */ song?: string | number
  colors: DriveColors
  playing: boolean
  /** The song's element, played here; null: another app plays it, and the car cruises. */ audio?: HTMLMediaElement | null
  /** The cover's square: the road goes away in its middle. */ room: RefObject<HTMLElement | null>
  /** Something else is in the square (the lyrics), of the same size. */ taken: boolean
  /** It can't be drawn here. */ onFail: () => void
}

/**
 * Behind the whole full player, for "Night drive": a car on an endless road of light, which changes lane on
 * the drums to avoid the blocks there (core `drive.ts`; drawn by `lib/driveScene.ts`, loaded only for
 * this). From song to song it's the same road: the car slows down, the colours turn into the next one's, and it
 * goes on at its pace. Paused, it comes to a stop, then no frame runs; under reduced motion it's a still picture.
 */
export default function NightDrive({ title, song, colors, playing, audio, room, taken, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const scene = useRef<DriveScene>(null)
  /** The road, what song it's for, and where the car last was on it. */
  const road = useRef<{ drive: Drive; song: unknown; place: number; pace?: number }>(null)
  const beat = useRef<DriveBeat | null>(null)
  /** How far aside the car is still drawn from where a new road has it, and how fast it goes there; how far over it; and the neon's light. Kept as the song, its sound and its title change, one after the other: none may jump. */
  const eased = useRef({ x: 0, across: 0, up: 0, glow: 0 })
  const now = useRef({ colors, playing, onFail, start: () => {}, measure: () => {} })
  now.current.colors = colors
  now.current.playing = playing
  now.current.onFail = onFail

  useEffect(() => {
    // One canvas a drawing: a context given back can't be had again.
    const surface = document.createElement('canvas')
    surface.className = 'absolute inset-0 size-full opacity-0 transition-opacity duration-500'
    holder.current!.prepend(surface)
    let live = true
    const fail = () => {
      if (!live) return
      no3d()
      now.current.onFail()
    }
    surface.addEventListener('webglcontextlost', fail)
    const sizes = new ResizeObserver(() => now.current.measure())
    // Made once the player has slid in: it takes the page a fifth of a second.
    new Promise((slid) => setTimeout(slid, openedAt + 600 - Date.now())).then(() => import('@/lib/driveScene')).then(({ driveScene }) => {
      if (!live) return
      const made = (scene.current = driveScene(surface, document.documentElement.classList.contains('tv')))
      made.color(now.current.colors, true)
      void made.ready.then(() => surface.classList.remove('opacity-0'))
      sizes.observe(surface)
      now.current.measure()
      now.current.start()
    }).catch(fail)
    return () => {
      live = false
      sizes.disconnect()
      scene.current?.end()
      scene.current = null
      surface.remove()
    }
  }, [])

  // The square moves with the page (another size, the lyrics in it), not by itself.
  useLayoutEffect(() => {
    const measure = (now.current.measure = () => {
      const [whole, square] = [holder.current?.getBoundingClientRect(), room.current?.getBoundingClientRect()]
      if (!whole?.width || !square?.width) return
      scene.current?.place({ width: whole.width, height: whole.height, x: square.left + square.width / 2 - whole.left, y: square.top + square.height / 2 - whole.top, square: square.width })
    })
    const sizes = new ResizeObserver(measure)
    if (room.current) sizes.observe(room.current)
    measure()
    return () => sizes.disconnect()
  }, [room, taken])

  const { neon, second, sky } = colors
  useEffect(() => {
    if (!scene.current) return
    scene.current.color(now.current.colors, matchMedia('(prefers-reduced-motion: reduce)').matches)
    // Paused, nothing runs: it does until they've changed.
    if (!now.current.playing) now.current.start()
  }, [neon, second, sky])

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const tv = document.documentElement.classList.contains('tv')
    const aside = eased.current
    let halt: (() => void) | undefined
    /**
     * The car at `place` in the song, on a new road unless it's where it was: it goes on from where it is, the
     * blocks there sink and others rise. `pace`: without a song to follow (it loads, or it's paused), at a speed of its own.
     */
    const at = (place: number, jumped: boolean, pace?: number) => {
      const was = road.current
      if (!was || jumped || was.pace !== pace || (pace === undefined && was.song !== song) || Math.abs(place - was.place) > 0.3) {
        const drive = newDrive(title, place, was ? { drive: was.drive, time: was.place } : undefined, !!was && pace === undefined && was.song !== song)
        if (was) {
          const [before, after] = [driveAt(was.drive, was.place), driveAt(drive, place)]
          aside.x += before.x - after.x
          aside.across += before.across - after.across
          aside.up += before.up - after.up
        }
        road.current = { drive, song: pace === undefined || !was ? song : was.song, place, pace }
      }
      const { drive } = road.current!
      road.current!.place = place
      driveOn(drive, pace === undefined ? beat.current : null, place, pace)
      return drive
    }
    /** Draws it; whether it still moves. */
    const draw = (drive: Drive, place: number, dt: number) => {
      // Back to the road as a spring that doesn't swing.
      const [pull, left] = [aside.across + 4 * aside.x, dt ? Math.exp(-4 * dt) : 0]
      aside.x = (aside.x + pull * dt) * left
      aside.across = (aside.across - 4 * pull * dt) * left
      // Sought or stopped in the middle of a jump, it comes down.
      aside.up *= dt ? Math.exp(-7 * dt) : 0
      const car = driveAt(drive, place)
      const x = car.x + aside.x
      const lit = still.matches || road.current!.pace !== undefined ? 0 : driveGlow(drive, beat.current, place)
      const glow = (aside.glow = Math.max(lit, dt ? aside.glow * Math.exp(-dt / 0.2) : 0))
      const changes = scene.current?.draw({ ...car, x, across: car.across + aside.across, up: Math.max(0, car.up + aside.up), glow, blocks: drive.blocks, dt })
      const lane = String(Math.round(x / LANE))
      if (holder.current && holder.current.dataset.lane !== lane) holder.current.dataset.lane = lane
      if (holder.current) holder.current.toggleAttribute('data-flying', car.up > 0.3)
      return changes || car.speed > 0 || Math.abs(aside.x) > 0.01 || Math.abs(aside.up) > 0.01 || glow > 0.01
    }
    const start = () => {
      halt?.()
      halt = undefined
      if (!scene.current) return
      // Opened on a paused song, or under reduced motion: a still picture.
      if (still.matches || (!playing && !road.current)) {
        const place = audio?.currentTime ?? 0
        road.current = null
        const drive = at(place, false)
        draw(drive, place, 0)
        // It stands: played, it sets off.
        for (const knot of drive.knots) knot.speed = 0
        road.current!.pace = 0
        return
      }
      const drums = playing && audio ? listenDrums(audio) : null
      let known: unknown
      let last = performance.now() / 1000
      let frame = requestAnimationFrame(function tick(time) {
        frame = requestAnimationFrame(tick)
        const now = time / 1000
        // A TV's processor is slow: 30 frames a second. Elsewhere 60, evenly, on faster screens too.
        if (now - last < (tv ? 0.03 : 0.0135)) return
        // Never 0, which draws everything where it ends up: only for a still picture.
        const dt = Math.min(Math.max(now - last, 0.001), 0.1)
        last = now
        /** A clock of its own: another app's song, or none to follow. */
        const own = (road.current?.place ?? 0) + dt
        const heard = drums?.at(now, dt)
        if (heard && heard.beat !== known) {
          known = heard.beat
          beat.current = heard.beat && driveBeat(heard.beat)
        }
        if (!audio) beat.current = null
        const pace = !playing ? 0 : heard?.waiting ? ROLL : undefined
        const place = heard && pace === undefined ? heard.place + AHEAD : own
        const moves = draw(at(place, pace === undefined && !!heard?.jumped, pace), place, dt)
        // Stopped: nothing runs until something changes.
        if (!playing && !moves) cancelAnimationFrame(frame)
      })
      halt = () => {
        cancelAnimationFrame(frame)
        drums?.stop()
      }
    }
    now.current.start = start
    start()
    still.addEventListener('change', start)
    return () => {
      halt?.()
      now.current.start = () => {}
      still.removeEventListener('change', start)
    }
  }, [title, song, audio, playing])

  return (
    <div ref={holder} data-drive={playing ? 'playing' : 'still'} aria-hidden className="night-drive" />
  )
}
