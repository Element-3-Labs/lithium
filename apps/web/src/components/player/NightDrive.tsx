import { type Drive, driveAt, type DriveBeat, driveBeat, type DriveColors, driveGlow, driveOn, newDrive } from '@lithium/core'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { no3d } from '@/lib/canDraw3d'
import type { DriveScene } from '@/lib/driveScene'
import { listenDrums } from '@/lib/listenDrums'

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
 * this). Frames run only while the music plays; under reduced motion it's a still picture.
 */
export default function NightDrive({ title, song, colors, playing, audio, room, taken, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const scene = useRef<DriveScene>(null)
  /** The road, what song it's for, and where the car last was on it. */
  const road = useRef<{ drive: Drive; song: unknown; place: number }>(null)
  const beat = useRef<DriveBeat | null>(null)
  const now = useRef({ colors, onFail, start: () => {}, measure: () => {} })
  now.current.colors = colors
  now.current.onFail = onFail

  useEffect(() => {
    // One canvas a drawing: a context given back can't be had again.
    const surface = document.createElement('canvas')
    surface.className = 'absolute inset-0 size-full'
    holder.current!.prepend(surface)
    let live = true
    const fail = () => {
      if (!live) return
      no3d()
      now.current.onFail()
    }
    surface.addEventListener('webglcontextlost', fail)
    const sizes = new ResizeObserver(() => now.current.measure())
    import('@/lib/driveScene').then(({ driveScene }) => {
      if (!live) return
      const made = (scene.current = driveScene(surface, document.documentElement.classList.contains('tv')))
      made.color(now.current.colors, true)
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
  useEffect(() => scene.current?.color(now.current.colors, !playing || matchMedia('(prefers-reduced-motion: reduce)').matches), [neon, second, sky, playing])

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const tv = document.documentElement.classList.contains('tv')
    let halt: (() => void) | undefined
    /** The car at `place` in the song; on a new road, unless it's where it was. */
    const at = (place: number, jumped: boolean) => {
      const was = road.current
      if (!was || jumped || was.song !== song || Math.abs(place - was.place) > 0.5) {
        const before = was ? driveAt(was.drive, was.place) : undefined
        road.current = { drive: newDrive(title, place, before && { distance: before.distance, lane: was!.drive.lane }), song, place }
        // Fades in there, rather than blocks going from under one's eyes.
        if (was && !still.matches) holder.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], 450)
      }
      const { drive } = road.current!
      road.current!.place = place
      driveOn(drive, beat.current, place)
      return drive
    }
    const draw = (drive: Drive, place: number, dt: number) => {
      const car = driveAt(drive, place)
      scene.current?.draw({ ...car, glow: still.matches ? 0 : driveGlow(drive, beat.current, place), blocks: drive.blocks, dt })
      const lane = String(Math.round(car.x / 3.6))
      if (holder.current && holder.current.dataset.lane !== lane) holder.current.dataset.lane = lane
    }
    const start = () => {
      halt?.()
      halt = undefined
      if (!scene.current) return
      const place = audio?.currentTime ?? road.current?.place ?? 0
      if (!playing || still.matches) return draw(at(place, false), place, 0)
      const drums = audio ? listenDrums(audio) : null
      let known: unknown
      let last = performance.now() / 1000
      let frame = requestAnimationFrame(function tick(time) {
        frame = requestAnimationFrame(tick)
        const now = time / 1000
        // A TV's processor is slow: 30 frames a second.
        if (tv && now - last < 0.03) return
        const dt = Math.min(Math.max(now - last, 0), 0.1)
        last = now
        // Another app's song: a clock of its own.
        const heard = drums?.at(now, dt) ?? { beat: null, place: (road.current?.place ?? 0) + dt, jumped: false }
        if (heard.beat !== known) {
          known = heard.beat
          beat.current = heard.beat && driveBeat(heard.beat)
        }
        draw(at(heard.place, heard.jumped), heard.place, dt)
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
    <div ref={holder} data-drive={playing ? 'playing' : 'still'} aria-hidden className="night-drive">
      <div className="night-drive-shade" />
    </div>
  )
}
