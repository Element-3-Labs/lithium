import { BOUNCE } from './noCover'

/**
 * The drums the bouncing logo follows with "React to the music". `drums.ts` finds a song's by reading it
 * ahead, on the device: exact, from the first. Where it can't be read (a live station),
 * `createBeatFinder` learns them as the song plays, from its bass level alone: a song repeats them from
 * bar to bar, so what was heard says when the next ones fall. Shared by the web UI and the Apple TV app.
 */

/** The drums: when they fall (seconds, in order), and how long until each comes back (Infinity: they're the whole song's); and when it's known, how hard each hits (0 to 1, 0: too soon after another for more than a soft light), and whether it's a snare. */
export type Beat = { bar: number; kicks: number[]; powers?: number[]; snares?: boolean[] }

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

/** How hard the drum at `time` hits, and whether it's a snare. */
function drumAt({ kicks, powers, snares }: Beat, time: number): Pick<Bounce, 'power' | 'snare'> {
  'worklet'
  if (!powers) return { power: USUAL, snare: null }
  let nearest = 0
  for (let i = 1; i < kicks.length; i++) if (Math.abs(kicks[i]! - time) < Math.abs(kicks[nearest]! - time)) nearest = i
  return { power: powers[nearest] ?? USUAL, snare: snares?.[nearest] ?? null }
}

/** Two drums closer than this (s) are one: the eye wouldn't tell. */
const CLOSEST = 0.07
/** With no drum for this long (s), it goes on at its own speed. */
const BREAK = 4
/** Its speed as it leaves a side, against its mean one: it gathers speed on the way, and hits the next at about 2.3 times. */
const LEAVING = 0.35

/**
 * Where the mark is on its path (seconds at its own speed); when it left a side for the one it's to touch
 * on the drum at `aim`. Both 0: it's on its way at its own speed. `from` -1: to start, on the next drum.
 * `pace`: how fast it was going as it touched the last side, 1 at its own speed; `power` and `snare`: how hard
 * the drum it touched it on hit, and whether it was a snare (`Beat`; null: no drum, or not known).
 */
export type Bounce = { path: number; from: number; aim: number; pace: number; power: number; snare: boolean | null }
/** The power of a drum like the others, or of none. */
export const USUAL = 0.5
/** The most a soft light shines, against the usual one's (5% opaque where that's 9%): under a tenth of the screen's full luminance, also added to other lights. */
const SOFT = 0.6

/**
 * The light from a side touched at that `pace`, on a drum of that `power`: the faster the logo and the harder
 * the drum, the brighter it is (`bright`), and the sooner it's at its brightest (`rise`, of its time). A
 * fast one is over sooner, a hard one later (`time`). All against a hit at the mark's own speed. A snare's
 * is larger (`size`) and brighter than a bass drum's. With no `power` (quick drums) it's soft and short: at
 * most `SOFT`, too faint a change to count as a flash for people sensitive to them, however many come.
 */
export function lightPush({ pace, power, snare }: Pick<Bounce, 'pace' | 'power' | 'snare'>): { time: number; bright: number; rise: number; size: number } {
  'worklet'
  const push = Math.min(2.6, Math.max(0.75, pace ** 0.35))
  const [size, light] = snare === null ? [1, 1] : snare ? [1.7, 1.35] : [0.8, 0.75]
  if (!power) return { time: 0.5 / push, bright: Math.min(SOFT, 0.6 * push ** 0.85 * light), rise: 0.15 / push, size }
  return { time: (0.8 + 0.4 * power) / push, bright: Math.min(1.8, push ** 0.85 * (0.45 + 1.1 * power) * light), rise: 0.1 / push, size }
}

/** How far a light is `time` seconds after the hit: it leaves at the logo's `speed` (any unit a second), and slows down to a stop as it goes out (`life`, s), or at `most`. */
export function lightAt(speed: number, life: number, most: number, time: number): number {
  'worklet'
  const far = Math.min((speed * life) / 2, most)
  const left = Math.max(0, 1 - (speed * time) / (2 * far || 1))
  return far * (1 - left ** 2)
}

/**
 * The mark one frame (`dt` seconds) later, `now`: it touches a side at every drum, going from one
 * to the next in the time between the two however far that is, gathering speed until it hits. Where it goes
 * next, and how fast, is settled as it leaves a side: never on the way. Its way is never changed, so
 * corners are still met.
 */
export function bounceToBeat({ path, from, aim, ...last }: Bounce, beat: Beat, now: number, dt: number): Bounce {
  'worklet'
  type Hit = Pick<Bounce, 'pace' | 'power' | 'snare'>
  const sideBefore = Math.max(Math.floor(path / BOUNCE.x + 1e-6) * BOUNCE.x, Math.floor(path / BOUNCE.y + 1e-6) * BOUNCE.y)
  const sideAfter = (place: number) => Math.min((Math.floor(place / BOUNCE.x + 1e-6) + 1) * BOUNCE.x, (Math.floor(place / BOUNCE.y + 1e-6) + 1) * BOUNCE.y)
  // To the next drum; or, with none for long, at its own speed to the next side, when that's before it.
  const leave = (place: number, time: number, after: number, hit: Hit, wait = BREAK): Bounce => {
    const drum = kickAfter(beat, after)
    const free = drum === Infinity || (drum - time > wait && drum - time > sideAfter(place) - place)
    return free ? { path: place, from: 0, aim: 0, ...hit } : { path: place, from: time, aim: drum, ...hit }
  }
  const next = sideAfter(path)
  // Just starting, or the page was held up past its drum. It sets off at once: with time to spare before the first drum, at its own speed rather than crawling to it.
  if (from < 0 || (aim && aim < now - 0.25)) ({ from, aim } = leave(path, now - dt, now + dt, last, 0))
  if (!aim) {
    const then = path + dt < next ? null : leave(next, now, now + CLOSEST, { pace: 1, power: USUAL, snare: null })
    return then?.aim ? then : { path: path + dt, from: 0, aim: 0, ...(then ? { pace: 1, power: USUAL, snare: null } : last) }
  }
  // The same drum, as it's known better and better.
  const same = kickAfter(beat, aim - CLOSEST)
  const to = Math.abs(same - aim) <= CLOSEST ? same : aim
  // There, to the nearest frame: on the side exactly, and off to the next one.
  if (to - now <= dt / 2) return leave(next, to, to + CLOSEST, { pace: ((3 - 2 * LEAVING) * (next - sideBefore)) / Math.max(to - from, CLOSEST), ...drumAt(beat, to) })
  const left = next - path
  // How much of the way is left after each part of the time: this frame's share of what was left before it.
  const remains = (time: number) => {
    const part = Math.min(1, Math.max(0, (time - from) / (to - from)))
    return 1 - part * ((1 - LEAVING) * part ** 2 + LEAVING)
  }
  return { path: next - left * Math.min(0.999, remains(now) / remains(now - dt)), from, aim: to, ...last }
}
