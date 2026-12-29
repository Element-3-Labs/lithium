import { BOUNCE } from './noCover'

/**
 * The beat of the music playing, found from its bass level alone (what "React to the music" hears),
 * as it plays: nothing is analysed ahead or kept. Shared by the web UI and the Apple TV app.
 */

/** Seconds between two beats, and when one falls (on the clock given to `hear`). */
export type Beat = { period: number; at: number }
export type BeatFinder = {
  /** The bass level (any scale) at `now` (seconds, any clock). Call it as often as levels come. */
  hear(level: number, now: number): void
  /** The beat, once there's a clear one. */
  beat(): Beat | null
  /** A new song, or a jump in it: it listens afresh. */
  reset(): void
}

/** The level is kept every 20 ms, for the last 8 s. */
const STEP = 0.02
const KEPT = 400
/** What it needs before it says anything (5 s), and how often it looks again (0.5 s). */
const ENOUGH = 250
const AGAIN = 25
/** 80 to 160 beats a minute: slower and faster songs are counted in halves or doubles, which bounce as well. */
const SHORTEST = 0.375
const LONGEST = 0.75
/** The farthest repeats compared (s): the longer, the finer the tempo. */
const REACH = 4
/** How long after the beat its rise is the highest. */
const LATE = 0.035
/** How alike the repeats must be (1: exactly) for a beat to be clear. */
const CLEAR = 0.3

export function createBeatFinder(): BeatFinder {
  let rises: number[] = []
  let levels: number[] = []
  let last = 0
  let level = 0
  let since = 0
  let found: Beat | null = null

  const look = (): Beat | null => {
    const mean = rises.reduce((sum, x) => sum + x, 0) / rises.length
    const x = rises.map((value) => value - mean)
    const alike = (lag: number) => {
      let sum = 0
      for (let i = lag; i < x.length; i++) sum += x[i]! * x[i - lag]!
      return sum / (x.length - lag)
    }
    const whole = alike(0)
    if (whole <= 0) return null
    const table = Array.from({ length: REACH / STEP + 2 }, (_, lag) => alike(lag) / whole)
    const between = (list: number[], at: number) => {
      const i = Math.floor(at)
      return (list[i] ?? 0) + ((list[i + 1] ?? 0) - (list[i] ?? 0)) * (at - i)
    }
    // The spacing whose repeats (one beat later, two, three…) are the most alike.
    let period = 0
    let best = -1
    for (let p = SHORTEST; p < LONGEST; p += 0.001) {
      let sum = 0
      let count = 0
      for (let lag = p; lag <= REACH; lag += p, count++) sum += between(table, lag / STEP)
      if (sum / count > best) [best, period] = [sum / count, p]
    }
    if (best < CLEAR) return null
    // Where on that spacing the bass rises the most, the latest beats counting more.
    let at = 0
    let most = -1
    for (let back = 0; back < period; back += STEP / 2) {
      let sum = 0
      for (let i = rises.length - 1 - back / STEP, weight = 1; i >= 0; i -= period / STEP, weight *= 0.9) sum += weight * between(rises, i)
      if (sum > most) [most, at] = [sum, last - back - LATE]
    }
    return { period, at }
  }

  const finder: BeatFinder = {
    hear(heard, now) {
      // The first one, or a gap (paused, hidden): what was heard before no longer lines up.
      if (!levels.length || now < last || now - last > 0.5) {
        finder.reset()
        last = now
        level = heard
        levels = [heard]
        return
      }
      const before = last
      const from = level
      while (last + STEP <= now) {
        last += STEP
        const part = now > before ? (last - before) / (now - before) : 1
        levels.push(from + (heard - from) * part)
        // How much it rose in 60 ms: a kick starts there, whatever plays on under it.
        rises.push(Math.max(0, levels.at(-1)! - (levels.at(-4) ?? levels[0]!)))
        since++
      }
      level = heard
      if (levels.length > 8) levels = levels.slice(-4)
      if (rises.length > KEPT) rises = rises.slice(-KEPT)
      if (rises.length >= ENOUGH && since >= AGAIN) {
        since = 0
        found = look()
      }
    },
    beat: () => found,
    reset() {
      rises = []
      levels = []
      since = 0
      found = null
    },
  }
  return finder
}

/** The slowest and fastest the mark goes to meet a beat, against its own speed. */
export const PACE = { slowest: 0.5, fastest: 2 } as const

/**
 * How fast the mark should go (1: its own speed), `path` seconds into its path at its own speed, to
 * touch the next side on a beat: the one nearest to when it would get there at `pace`. Its way is
 * never changed, so corners are still met. Without a beat, its own speed.
 */
export function paceToBeat(path: number, pace: number, beat: Beat | null, now: number): number {
  'worklet'
  if (!beat) return 1
  const next = Math.min((Math.floor(path / BOUNCE.x + 1e-6) + 1) * BOUNCE.x, (Math.floor(path / BOUNCE.y + 1e-6) + 1) * BOUNCE.y)
  const left = next - path
  // Nearly there: any change now would show.
  if (left < 0.06) return pace
  let best = 0
  // On a beat; two sides too close for that, between two.
  for (const every of [beat.period, beat.period / 2]) {
    const nearest = Math.round((now + left / pace - beat.at) / every)
    for (let n = nearest - 2; n <= nearest + 2; n++) {
      const wait = beat.at + n * every - now
      const speed = wait > 0 ? left / wait : 0
      if (speed < PACE.slowest || speed > PACE.fastest) continue
      if (!best || Math.abs(Math.log(speed / pace)) < Math.abs(Math.log(best / pace))) best = speed
    }
    if (best) return best
  }
  return 1
}
