import { driftAt } from './noCover'

/**
 * The drums the caged logo follows with "React to the music". `drums.ts` finds a song's by reading it
 * ahead, on the device: exact, from the first. Where it can't be read (a live station),
 * `createBeatFinder` learns them as the song plays, from its bass level alone: a song repeats them from
 * bar to bar, so what was heard says when the next ones fall. Shared by the web UI and the Apple TV app.
 */

/** The drums: when they fall (seconds, in order), and how long until each comes back (Infinity: they're the whole song's); and when it's known, how hard each hits (0 to 1, 0: too soon after another for more than a soft light), whether it's a snare, and how strong the song is there (0: its quiet parts, 1: its main one). */
export type Beat = { bar: number; kicks: number[]; powers?: number[]; snares?: boolean[]; energies?: number[] }

export type BeatFinder = {
  /** The bass level (any scale) at `now` (seconds, any clock). Call it as often as levels come. */
  hear(level: number, now: number): void
  /** The drums, once they clearly repeat. */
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
/** 60 to 180 beats a minute; faster songs count as half as fast, their drums are all there the same. */
const SHORTEST = 0.333
const LONGEST = 1
/** The farthest repeats compared (s): the longer, the finer the tempo. */
const REACH = 4
/** How long after the beat its rise is the highest. */
const LATE = 0.035
/** How much of the strongest drum's rise makes a drum. */
const DRUM = 0.3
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
    // How alike the bass is one spacing later, two, three…, for each spacing.
    const spacings: number[] = []
    for (let p = SHORTEST; p <= LONGEST; p += 0.001) spacings.push(p)
    const scores = spacings.map((p) => {
      let sum = 0
      let count = 0
      for (let lag = p; lag <= REACH; lag += p, count++) sum += between(table, lag / STEP)
      return sum / count
    })
    const best = Math.max(...scores)
    if (best < CLEAR) return null
    // Twice the spacing is as alike: the shortest of the best ones is from one drum to the next.
    const period = spacings[scores.findIndex((score, i) => score >= 0.85 * best && score >= (scores[i - 1] ?? 0) && score >= (scores[i + 1] ?? 0))]!
    // A bar: the shortest of 1, 2, 4 and 8 beats that repeats about as well as the best.
    const bars = [1, 2, 4, 8].map((beats) => beats * period).filter((bar) => bar <= REACH)
    // Near each, the exact one: a hundredth of a second off, and the bars before no longer line up.
    const exact = bars.map((bar) => {
      let [top, length] = [-1, bar]
      for (let b = bar - 0.03; b <= bar + 0.03; b += 0.002) if (between(table, b / STEP) > top) [top, length] = [between(table, b / STEP), b]
      return { top, length }
    })
    const most = Math.max(...exact.map(({ top }) => top))
    const bar = exact.find(({ top }) => top >= 0.92 * most)!.length
    // The bar just heard, with those before it laid over, each counting less.
    const size = Math.round(bar / STEP)
    const laid = Array.from({ length: size }, (_, back) => {
      let [sum, weights] = [0, 0]
      for (let i = rises.length - 1 - back, weight = 1; i >= 0; i -= bar / STEP, weight *= 0.7) [sum, weights] = [sum + weight * between(rises, i), weights + weight]
      return sum / weights
    })
    const strongest = Math.max(...laid)
    const kicks: number[] = []
    for (let back = size - 1; back >= 0; back--) {
      const here = laid[back]!
      const [before, after] = [laid[(back + 1) % size]!, laid[(back - 1 + size) % size]!]
      if (here < DRUM * strongest || here < before || here <= after) continue
      // Between two of the 20 ms steps.
      const shift = (after - before) / (2 * (2 * here - before - after) || 1)
      kicks.push(last - (back - shift) * STEP - LATE)
    }
    return { bar, kicks }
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

/** The first drum after `time`. */
export function kickAfter({ bar, kicks }: Beat, time: number): number {
  'worklet'
  let first = Infinity
  for (const kick of kicks) {
    const next = kick > time && bar === Infinity ? kick : kick + (Math.floor((time - kick) / bar) + 1) * bar
    if (next < first) first = next
  }
  return first
}

/** What the drum of a hit gives its light: how hard it hit, whether it was a snare (null: not known), and how strong the song is there (`Beat`). */
export type Drum = { power: number; snare: boolean | null; energy: number }
/** A drum of which nothing more is known. */
// shortcut: a live station, or a song too long to read ahead, has lights of one strength; following it would take keeping its loudness over the last minutes as it plays.
const USUAL: Drum = { power: 0.5, snare: null, energy: 0.6 }

/** The drum at `time`. */
function drumAt({ kicks, powers, snares, energies }: Beat, time: number): Drum {
  'worklet'
  if (!powers) return USUAL
  let nearest = 0
  for (let i = 1; i < kicks.length; i++) if (Math.abs(kicks[i]! - time) < Math.abs(kicks[nearest]! - time)) nearest = i
  return { power: powers[nearest] ?? USUAL.power, snare: snares?.[nearest] ?? null, energy: energies?.[nearest] ?? USUAL.energy }
}

/** Two drums closer than this (s) are one: the eye wouldn't tell. */
const CLOSEST = 0.07
/** How long (s) it takes to be thrown at a wall, and to come back to its drift. Less when the drums are closer: from wall to wall. */
const THROW = 0.3
const BACK = 0.6
/** A drum closer than this (s) when it's first known is let go: it would have to jump there. */
const SOONEST = 0.2
/** How far along a wall it may hit, from its middle (0) to its ends (1). */
const ALONG = 0.8

type Place = { x: number; y: number }
/**
 * The mark in its cage. `x`, `y`: where it is, 0 in the middle, -1 and 1 against a wall. It left `last` at
 * `from` (-1: to be planned afresh) and hits the wall at `next` on the drum at `aim` (Infinity: none).
 * `hits`: how many walls it hit; `way`: how fast it came to the last one (a second); `drum`: the one that threw it.
 */
export type Cage = Place & { drift: number; from: number; aim: number; last: Place; next: Place; hits: number; way: Place; drum: Drum }

/** The mark as a song starts, `drift` seconds into its drift (`driftStart`). */
export function cageAt(drift: number): Cage {
  const place = driftAt(drift)
  return { ...place, drift, from: -1, aim: Infinity, last: place, next: place, hits: 0, way: { x: 0, y: 0 }, drum: USUAL }
}

/** A place on any wall but the one `last` is on. */
function otherWall(last: Place): Place {
  'worklet'
  const walls = [0, 1, 2, 3].filter((wall) => (wall < 2 ? last.x : last.y) !== (wall % 2 ? 1 : -1))
  const wall = walls[Math.floor(Math.random() * walls.length)]!
  const [side, along] = [wall % 2 ? 1 : -1, ALONG * (2 * Math.random() - 1)]
  return wall < 2 ? { x: side, y: along } : { x: along, y: side }
}

/**
 * The mark one frame (`dt` seconds) later, at `now` on the drums' clock: it drifts about the middle, is
 * against a wall at every drum, and comes back. Always between its drift and one or two places on the
 * walls: it can't leave the cage. Once thrown, nothing changes its way.
 */
export function stepCage(cage: Cage, beat: Beat | null, now: number, dt: number): Cage {
  'worklet'
  const drums = beat ?? { bar: Infinity, kicks: [] }
  const drift = cage.drift + dt
  const middle = driftAt(drift)
  let { from, aim, last, next } = cage
  // Just starting, or the page was held up past its drum.
  let afresh = from < 0 || aim < now - 0.25
  if (!afresh && aim - now > THROW) {
    // Not thrown yet: the drums may be known better, or no longer.
    const drum = kickAfter(drums, Math.max(now + SOONEST, from + CLOSEST))
    if (drum !== aim && !(Math.abs(drum - aim) <= CLOSEST)) afresh = true
    else aim = drum
  }
  // From where it is: it never jumps.
  if (afresh) {
    last = { x: cage.x, y: cage.y }
    from = now - dt
    aim = kickAfter(drums, now + SOONEST)
    next = otherWall(last)
  }
  const thrown = Math.min(THROW, aim - from)
  // There, to the nearest frame.
  if (aim - now <= dt / 2) {
    const way = { x: (3 * (next.x - middle.x)) / thrown, y: (3 * (next.y - middle.y)) / thrown }
    return { ...next, drift, from: aim, aim: kickAfter(drums, aim + CLOSEST), last: next, next: otherWall(next), hits: cage.hits + 1, way, drum: drumAt(drums, aim) }
  }
  // How much the wall it left still holds it, and how much the next one has it.
  const left = Math.max(0, 1 - (now - from) / Math.min(BACK, aim - from)) ** 3
  const there = Math.max(0, 1 - (aim - now) / thrown) ** 3
  const between = (way: 'x' | 'y') => middle[way] + (last[way] - middle[way]) * left + (next[way] - middle[way]) * there
  return { ...cage, x: between('x'), y: between('y'), drift, from, aim, last, next }
}

/** The most a soft light shines, against the usual one's (5% opaque where that's 9%): under a tenth of the screen's full luminance, also added to other lights. */
const SOFT = 0.6
/** The brightest light. */
export const BRIGHTEST = 1.8
/** What's left of a light in the song's quietest parts. */
const QUIET = 0.3

/**
 * The light from a wall hit on that drum: the harder it is, the brighter (`bright`) and the longer
 * (`time`); it's at its brightest after `rise` of its time. A snare's is larger (`size`) and brighter than a
 * bass drum's. All as strong as the song is there. With no `power` (quick drums) it's soft and short: at
 * most `SOFT`, too faint a change to count as a flash for people sensitive to them, however many come.
 */
export function lightPush({ power, snare, energy }: Drum): { time: number; bright: number; rise: number; size: number } {
  'worklet'
  const [size, light] = snare === null ? [1, 1] : snare ? [1.7, 1.35] : [0.8, 0.75]
  // After the limits: the main part is as bright as they let it be, the others less.
  const strength = QUIET + (1 - QUIET) * energy
  if (!power) return { time: 0.23, bright: Math.min(SOFT, 1.2 * light) * strength, rise: 0.07, size }
  return { time: 0.37 + 0.18 * power, bright: Math.min(BRIGHTEST, (0.9 + 2.1 * power) * light) * strength, rise: 0.045, size }
}

/** How far a light is `time` seconds after the hit: it leaves at the logo's `speed` (any unit a second), and slows down to a stop as it goes out (`life`, s), or at `most`. */
export function lightAt(speed: number, life: number, most: number, time: number): number {
  'worklet'
  const far = Math.min((speed * life) / 2, most)
  const left = Math.max(0, 1 - (speed * time) / (2 * far || 1))
  return far * (1 - left ** 2)
}
