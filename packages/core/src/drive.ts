import { type Beat, kickAfter } from './beat'

/**
 * The road of "Night drive", the full-screen player's animation: a car on an endless road of three lanes,
 * which changes lane on the drums. Where the car is comes from the song's own clock, and the blocks are
 * put where it will be: it leaves their lane on the beat, however the frames fall. It's made a few
 * seconds ahead as the song plays, always the same for a song played from its start. Only numbers here, nothing drawn: metres, seconds.
 */

export const LANE = 3.6
export const CAR = { width: 1.95, length: 5.2 }
export const BLOCK = { width: 2.1, length: 1.1, height: 1 }
/** A wedge the car jumps off. */
export const RAMP = { width: 2.7, length: 6.5, height: 0.95 }
/** How long the car is in the air (s; with the ramp, a second at most), how much of it is its fall, and how high it hangs (m): it hangs up there, then strikes the road. Then from one jump to the next at least (s). */
const AIR = 0.7
const FALL = 0.15
const HANG = 2.8
const RARE = 8
/** How fast it goes at least to jump (m/s): slower, it would be longer on the ramp than in the air. */
const RUN_UP = 30
/** A drum is worth a jump where the song is this strong at least, on a bass drum, only the hardest of them (this part), and none harder this near (s). */
const STRONG = 0.7
const HARDEST = 0.4
const ALONE = 1
/** A slower car, overtaken as a block is avoided; how fast it goes (m/s: slow enough for it to go through no block in sight), and from what speed on there's room for it. */
export const TRAFFIC = { width: 1.85, length: 4.5 }
const TRAFFIC_SPEED = 9
const TRAFFIC_FROM = 50
/** From this far on (m), it isn't seen what it goes through. */
const HIDDEN = 130
/** What's rarer, from one to the next at least (s): where the song sets off, which it's sped up to, and elsewhere in a song where it seldom does; doors. */
const APART = { start: 28, startAnyway: 40, doors: 14 }
/** Arrows are never where the song is calm: at least so many drums, this strong on average, over the seconds before them, and before the drum they speed up to. */
const LIVELY = { over: 5, drums: 6, strength: 0.5 }
/** How long before the song sets off the car speeds up (s); and around when it starts to, no ramp or doors: arrows are on the road (s, from the song's start). */
const BOOST = 2.6
const ARROWS = [-3.1, -0.8] as const
/** How far apart two drums are for doors to close on (s), and how wide the doors are open at last (m). */
const PAIR = [0.55, 1.6] as const
export const DOORS = { open: 9, half: 5.6, narrow: 3.1, height: 2.3 }
/** Between its axles (m). */
const WHEELS = 3

/** The slower it goes, the longer a lane change takes and the farther apart they are: at least `GAP`, which also keeps the strong lights under two a second. */
const GAP = 0.6
const gapAt = (speed: number) => Math.max(GAP, 15 / speed)
const swerveAt = (speed: number) => Math.min(0.95, Math.max(0.45, 13 / speed))
/** From an outer lane at this speed (m/s), it now and then goes straight to the other one, in a little longer. */
const SWEEP = { from: 45, often: 0.4, long: 1.25 }
/** One without a drum. */
const DRIFT = 1.8
/** How long after the drum the car's nose passes the block it avoided, against how long the lane change takes: as near as it can be without touching. */
const PAST = 0.24
/** How far ahead the road is made when the whole song's drums are known: out of sight (m, and s at most). Else (s): with drums foretold from those heard, then without, when they may come any moment. */
const SEEN = 240
const AHEAD = 25
const FORETOLD = 4.5
const UNKNOWN = 2
/** From a fresh start, the first drum it may answer: the block has to be seen coming. */
const SOONEST = 1.2
/** Metres a second: in the calmest music, in the most nervous, and with none known. */
export const SLOWEST = 14
export const FASTEST = 76
const CRUISE = 40
/** While a song loads; and what it slows down to between two songs, for `BETWEEN` s at most. */
export const ROLL = 11
const BETWEEN = 3
/** How many drums a second are calm, and how many nervous; counted this long before and after (s). */
const [CALM, NERVOUS] = [0.7, 3.6]
const AROUND = 4
const KNOT = 0.5

/** A lane change, halfway at `at`; or a jump, back on the road at `at`, off the ramp whose top is at `top`, so many seconds (`long`) after it began to climb. */
type Move = { at: number; from: number; to: number; long: number; beat: boolean; top?: number; /** Or it stays in its lane, between two doors which close on this drum, then at `at`. */ doors?: number }
const begins = ({ at, long, top, doors }: Move) => (top === undefined && doors === undefined ? at - long / 2 : at - long)
const ends = ({ at, long, top, doors }: Move) => (doors !== undefined ? at + 0.12 : top === undefined ? at + long / 2 : at)
/**
 * What's on the road, by its middle. Without a `kind`, a block to avoid. `ramp`: to jump off. `car`: slower, to overtake
 * (`blockAt`). Across the whole road: `boost`, arrows which speed it up;
 * `doors`, which close about `x` on `first`, then `at`.
 */
export type Block = { distance: number; lane: number; kind?: 'ramp' | 'car' | 'boost' | 'doors'; at?: number; first?: number; x?: number }
/** Where it is at `time`: only a car moves. */
export const blockAt = ({ distance, kind, at }: Block, time: number) => (kind === 'car' ? distance + TRAFFIC_SPEED * (time - at!) : distance)
/** How wide the doors are open at `time` (m): they slam on the drums. */
export function doorsAt({ first, at }: Block, time: number): number {
  const shut = (drum: number) => Math.min(1, Math.max(0, 1 - (drum - time) / 0.14)) ** 2
  return DOORS.open - (DOORS.open - DOORS.half) * shut(first!) - (DOORS.half - DOORS.narrow) * shut(at!)
}
/** The road made so far. `slow`: until when it goes slowly, a song having ended. `knots`: how far and how fast the car is every `KNOT` seconds. */
export type Drive = { seed: number; start: number; known: number; slow: number; knots: { at: number; distance: number; speed: number }[]; moves: Move[]; blocks: Block[]; lane: number; /** When it last landed. */ jumped: number; /** Until when what's rarer is made. */ placed: number; /** When it was, or will be, sped up. */ boosts: number[] }

/** The drums the car answers (the hardest, far enough apart), all of them, the bass drums it may land a jump on, and how fast it goes to them: quick where they are many and the song is strong, slow where it's calm. */
export type DriveBeat = { all: Beat; picked: Beat; landings: Beat; /** What's rarer, in a song known whole: when it's there. Where it sets off, sped up to; doors. */ starts: number[]; doors: [number, number][]; speed: (time: number) => number }

/** What the car answers of the song's drums. Once a song (or each time a live station's are known better). */
export function driveBeat(beat: Beat): DriveBeat {
  const { bar, kicks, powers, energies } = beat
  const whole = bar === Infinity
  // How many drums there are before each time, for how many there are around it.
  const before = (time: number) => {
    let [low, high] = [0, kicks.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (kicks[middle]! < time) low = middle + 1
      else high = middle
    }
    return low
  }
  const speed = (time: number) => {
    const from = Math.max(0, time - AROUND)
    const many = whole ? (before(time + AROUND) - before(from)) / (time + AROUND - from) : kicks.length / bar
    // Quick most of the time; calm parts are truly slow.
    const nervous = Math.min(1, Math.max(0, (many - CALM) / (NERVOUS - CALM))) ** 0.6 * (0.55 + 0.45 * energyAt(beat, time))
    return SLOWEST + (FASTEST - SLOWEST) * nervous * nervous * (3 - 2 * nervous)
  }
  const apart = (a: number, b: number) => (whole ? Math.abs(a - b) : Math.min(Math.abs(a - b) % bar, bar - (Math.abs(a - b) % bar)))
  // By the second: only the neighbours have to be looked at.
  const kept = new Set<number>()
  const taken = new Map<number, number[]>()
  for (const i of kicks.map((_, i) => i).sort((a, b) => (powers?.[b] ?? 0) - (powers?.[a] ?? 0) || a - b)) {
    const at = kicks[i]!
    const second = Math.floor(at)
    const near = whole ? [-2, -1, 0, 1, 2].flatMap((by) => taken.get(second + by) ?? []) : [...taken.values()].flat()
    const gap = gapAt(speed(at))
    if (near.some((other) => apart(other, at) < gap - 1e-6)) continue
    kept.add(i)
    taken.set(second, [...(taken.get(second) ?? []), at])
  }
  const only = <T>(list: T[] | undefined) => list?.filter((_, i) => kept.has(i))
  const picked: Beat = { bar, kicks: only(kicks)!, powers: only(powers), energies: only(energies) }
  // The bass drums, in order: also those too near a snare to change lane on.
  const bass = kicks.flatMap((at, i) => (beat.snares?.[i] ? [] : [{ at, power: powers?.[i] ?? 0, energy: energies?.[i] ?? 0 }]))
  const hard = bass.map(({ power }) => power).filter(Boolean).sort((a, b) => b - a)
  const least = hard[Math.floor(hard.length * HARDEST)] ?? Infinity
  const landings: Beat = {
    bar,
    kicks: bass.flatMap(({ at, power, energy }, i) => {
      if (energy < STRONG || power < least) return []
      for (const way of [-1, 1]) for (let k = i + way; bass[k] && Math.abs(bass[k]!.at - at) < ALONE; k += way) if (bass[k]!.power > power) return []
      return [at]
    }),
  }
  // What's rarer: the best places for each, far enough apart.
  const best = <T>(list: T[], at: (one: T) => number, score: (one: T) => number, gap: number, taken: T[] = []) => {
    for (const one of [...list].sort((a, b) => score(b) - score(a) || at(a) - at(b))) if (taken.every((other) => Math.abs(at(other) - at(one)) >= gap)) taken.push(one)
    return taken
  }
  const same = (at: number) => at
  let starts: number[] = []
  let doors: [number, number][] = []
  if (whole && energies?.length) {
    // How strong the song is in the seconds before: 0 where it's calm, with weak drums or few of them.
    const strengthTo = (at: number) => {
      const [from, to] = [before(at - LIVELY.over), before(at)]
      const strength = energies.slice(from, to).reduce((sum, energy) => sum + energy, 0) / Math.max(1, to - from)
      return to - from >= LIVELY.drums && strength >= LIVELY.strength ? strength : 0
    }
    // Before a drum, and before the arrows which speed up to it.
    const lively = (at: number) => strengthTo(at - BOOST) && strengthTo(at)
    // How much stronger it is from this drum on: a part sets off there.
    const rises = new Map(kicks.map((at, i) => [at, energies[i]! >= STRONG && lively(at) ? energies[i]! - lively(at) : 0]))
    starts = best(kicks.filter((at) => rises.get(at)! >= 0.3), same, (at) => rises.get(at)!, APART.start)
    const powerAt = new Map(bass.map(({ at, power }) => [at, power]))
    starts = best(landings.kicks.filter((at) => at > 12 && lively(at)), same, (at) => powerAt.get(at) ?? 0, APART.startAnyway, starts).sort((a, b) => a - b)
    const clear = (at: number) => starts.every((start) => at - start <= ARROWS[0] || at - start >= ARROWS[1])
    const answered = picked.kicks.map((at, i) => ({ at, power: picked.powers?.[i] ?? 0, energy: picked.energies?.[i] ?? 0 }))
    const usual = answered.map(({ power }) => power).sort((a, b) => a - b)[answered.length >> 1] ?? 0
    const pairs = answered.flatMap(({ at, power, energy }, i) => {
      const next = answered[i + 1]
      return next && next.at - at >= PAIR[0] && next.at - at <= PAIR[1] && Math.min(power, next.power) >= usual && Math.min(energy, next.energy) >= 0.5 && clear(at) && clear(next.at) ? [{ first: at, at: next.at, power: power + next.power }] : []
    })
    doors = best(pairs, ({ at }) => at, ({ power }) => power, APART.doors).map(({ first, at }): [number, number] => [first, at]).sort((a, b) => a[0] - b[0])
    landings.kicks = landings.kicks.filter((at) => clear(at) && doors.every(([first, last]) => at < first - 0.5 || at > last + 1.5))
  }
  const boosted = (time: number) => Math.min(FASTEST, speed(time) * (starts.some((at) => time > at - BOOST && time < at + 0.5) ? 1.35 : 1))
  return { all: beat, picked, landings, starts, doors, speed: boosted }
}

/** A number from 0 to 1 that looks random, always the same for these. */
function chance(seed: number, at: number, which: number): number {
  let hash = Math.imul(seed ^ Math.round(at * 50), 0x9e3779b1) ^ Math.imul(which + 1, 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d)
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39)
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32
}

/** An empty road from `time` on. `before`: the one the car was on, and when, to go on from there (the song was sought, or stopped); `next`: for another song, which it slows down for first. */
export function newDrive(title: string, time: number, before?: { drive: Drive; time: number }, next = false): Drive {
  let seed = 0
  for (let i = 0; i < title.length; i++) seed = (Math.imul(seed, 31) + title.charCodeAt(i)) | 0
  const was = before && driveAt(before.drive, before.time)
  // The lane it's in, or going to: the road before was made further.
  const move = before && [...before.drive.moves].reverse().find((move) => begins(move) <= before.time)
  const lane = move?.to ?? before?.drive.moves[0]?.from ?? before?.drive.lane ?? 0
  return { seed, start: time, known: time, slow: next ? time + BETWEEN : time, knots: [{ at: time, distance: was?.distance ?? 0, speed: was?.speed ?? CRUISE }], moves: [], blocks: [], lane, jumped: time + SOONEST - RARE / 2, placed: time + SOONEST, boosts: [] }
}

/** How strong the song is at `time`: as at the nearest of its drums. */
function energyAt({ kicks, energies }: Beat, time: number): number {
  if (!energies?.length) return 0.6
  let nearest = 0
  for (let i = 1; i < kicks.length; i++) if (Math.abs(kicks[i]! - time) < Math.abs(kicks[nearest]! - time)) nearest = i
  return energies[nearest]!
}

/** Makes the road a little further, as the car comes to `time`: what's made never changes. Call it at every frame. `beat`: the drums, when they're known. `pace`: no song to follow, it only goes to that speed (0: it stops), and stays in its lane. */
export function driveOn(drive: Drive, beat: DriveBeat | null, time: number, pace?: number): void {
  const more = () => {
    const last = drive.knots.at(-1)!
    if (last.speed < 2 * ROLL) drive.slow = Math.min(drive.slow, last.at)
    const wanted = pace ?? (last.at < drive.slow ? ROLL : beat ? beat.speed(last.at + KNOT) : CRUISE)
    let speed = last.speed + (wanted - last.speed) * (pace === 0 ? 0.5 : 0.25)
    if (pace === 0 && speed < 0.5) speed = 0
    drive.knots.push({ at: last.at + KNOT, distance: last.distance + ((last.speed + speed) / 2) * KNOT, speed })
  }
  let until = time + (beat ? FORETOLD : UNKNOWN)
  const reach = () => {
    while (drive.knots.at(-1)!.at < until + 2) more()
  }
  reach()
  if (beat?.all.bar === Infinity) {
    const seen = distanceAt(drive, time) + SEEN
    while (drive.knots.at(-1)!.at < time + AHEAD && drive.knots.at(-1)!.distance < seen) more()
    until = Math.max(until, Math.min(time + AHEAD, drive.knots.find(({ distance }) => distance >= seen)?.at ?? Infinity))
    reach()
  }
  const between = (list: number[], from: number, to: number) => list.filter((at) => at > from && at <= to)
  if (beat && pace === undefined) {
    for (const at of between(beat.starts.map((at) => at - BOOST), drive.placed, until)) {
      drive.blocks.push({ distance: distanceAt(drive, at) + 4, lane: 0, kind: 'boost', at })
      drive.boosts.push(at)
    }
    drive.placed = Math.max(drive.placed, until)
  }
  while (pace === undefined) {
    const before = drive.moves.at(-1)
    const speed = before ? knotAt(drive, before.at).speed : CRUISE
    // Done with the change before, and past what's already made.
    const free = before ? ends(before) : drive.start
    const first = !before ? drive.start + SOONEST : before.beat ? before.at + gapAt(speed) - 1e-6 : free + swerveAt(speed) / 2
    const drum = beat ? kickAfter(beat.picked, Math.max(first, drive.known)) : Infinity
    // No drum for a while: it changes lane by itself now and then, well before the next one.
    const idle = Math.max((before?.at ?? drive.start) + 5 + 4 * chance(drive.seed, before?.at ?? drive.start, 0), free + DRIFT / 2, drive.known + 1e-6)
    const alone = idle + DRIFT < drum
    const at = alone ? idle : drum
    // A hard one soon after, for which this change would leave no time: it jumps instead, to land on that one, or goes through doors.
    if (beat && !alone && drum < Infinity) {
      const climb = (RAMP.length + CAR.length) / Math.max(RUN_UP, speed)
      const drop = kickAfter(beat.landings, Math.max(first, free + climb + AIR, drive.known, drive.jumped + RARE))
      const landing = drop <= until && knotAt(drive, drop - AIR - climb).speed < RUN_UP ? Infinity : drop
      const doors = beat.doors.find(([one, two]) => one >= Math.max(first, free + 0.15) && two > drive.known)
      const [jumps, passes] = [landing - AIR - climb, (doors?.[0] ?? Infinity) - 0.15]
      if (Math.min(jumps, passes) < drum + swerveAt(speed) / 2) {
        // Not in sight yet.
        if ((jumps < passes ? landing : doors![1]) > until) break
        if (jumps < passes) {
          const top = distanceAt(drive, landing - AIR)
          drive.moves.push({ at: landing, from: drive.lane, to: drive.lane, long: AIR + climb, beat: true, top })
          drive.blocks.push({ distance: top - RAMP.length / 2, lane: drive.lane, kind: 'ramp' })
          drive.jumped = landing
        } else {
          const [one, two] = doors!
          drive.moves.push({ at: two, from: drive.lane, to: drive.lane, long: two - one + 0.15, beat: true, doors: one })
          drive.blocks.push({ distance: distanceAt(drive, two) + CAR.length / 2 + 0.2, lane: 0, kind: 'doors', first: one, at: two, x: drive.lane * LANE })
        }
        continue
      }
    }
    if (at > until) break
    const from = drive.lane
    const there = knotAt(drive, at).speed
    const sweeps = !alone && from !== 0 && there >= SWEEP.from && chance(drive.seed, at, 4) < SWEEP.often
    const long = alone ? DRIFT : swerveAt(there) * (sweeps ? SWEEP.long : 1)
    const to = sweeps ? -from : from !== 0 ? 0 : chance(drive.seed, at, 1) < 0.5 ? -1 : 1
    drive.moves.push({ at, from, to, long, beat: !alone })
    drive.lane = to
    if (!alone) {
      // Its near face is where the car's nose will be.
      const met = at + PAST * long
      const near = distanceAt(drive, met) + CAR.length / 2
      const distance = near + BLOCK.length / 2
      // Now and then a slower car instead, where it has nothing to go through.
      const middle = near + TRAFFIC.length / 2
      const through = drive.blocks.some((block) => (block.kind === 'doors' || block.lane === from) && middle - block.distance < (HIDDEN * TRAFFIC_SPEED) / (TRAFFIC_FROM - TRAFFIC_SPEED) + TRAFFIC.length)
      if (!through && knotAt(drive, at).speed >= TRAFFIC_FROM && chance(drive.seed, at, 3) < 0.4) drive.blocks.push({ distance: middle, lane: from, kind: 'car', at: met })
      else drive.blocks.push({ distance, lane: from })
      // Now and then the third lane is shut too: only one way through. Not the one it crosses.
      const third = -from - to
      if (!sweeps && chance(drive.seed, at, 2) < 0.35) drive.blocks.push({ distance, lane: third })
    }
  }
  drive.known = Math.max(drive.known, until)
  // What's behind is forgotten.
  while (drive.knots.length > 2 && drive.knots[1]!.at < time - 1) drive.knots.shift()
  while (drive.moves.length > 1 && drive.moves[1]!.at < time - 2) drive.moves.shift()
  while (drive.boosts[0]! < time - 6) drive.boosts.shift()
  const gone = distanceAt(drive, time) - 30
  if (drive.blocks.some((block) => block.distance < gone)) drive.blocks = drive.blocks.filter((block) => block.distance >= gone)
}

function knotAt({ knots }: Drive, time: number) {
  let i = knots.length - 1
  while (i > 0 && knots[i]!.at > time) i--
  const [knot, next] = [knots[i]!, knots[i + 1] ?? knots[i]!]
  const since = time - knot.at
  const gain = (next.speed - knot.speed) / KNOT
  return { distance: knot.distance + knot.speed * since + (gain * since * since) / 2, speed: knot.speed + gain * since }
}
const distanceAt = (drive: Drive, time: number) => knotAt(drive, time).distance

/** Where the car is at `time`: its middle along the road and across it (from the middle lane), and how fast each way; the lane it's in, the next one from halfway there on; how high its wheels are (m) and how much its nose points up (radians); and how long ago it hit the road again; and how much it's sped up (0 to 1). */
export type DriveCar = { distance: number; speed: number; x: number; across: number; lane: number; up: number; nose: number; landed: number; boost: number; time: number }
export function driveAt(drive: Drive, time: number): DriveCar {
  const { distance, speed } = knotAt(drive, time)
  let i = drive.moves.length - 1
  while (i > 0 && begins(drive.moves[i]!) > time) i--
  const move = drive.moves[i]
  const jump = [...drive.moves].reverse().find((each) => each.top !== undefined && begins(each) <= time)
  const flight = { up: 0, nose: 0, landed: Infinity, boost: 0, time }
  for (const at of drive.boosts) {
    const since = time - at
    if (since >= 0) flight.boost = Math.max(flight.boost, Math.min(1, since / 0.2) * Math.min(1, Math.max(0, (BOOST + 0.7 - since) / 0.7)))
  }
  if (jump) {
    const slope = RAMP.height / RAMP.length
    const off = jump.at - AIR
    if (time >= jump.at) {
      flight.landed = time - jump.at
      // Its springs give, then hold.
      flight.nose = -0.05 * Math.exp(-flight.landed / 0.14) * Math.cos(13 * flight.landed)
    } else if (time < off) {
      // Its front wheels climb first.
      const [front, back] = [1, -1].map((way) => slope * Math.max(0, distance + (way * WHEELS) / 2 - jump.top! + RAMP.length)) as [number, number]
      flight.up = (front + back) / 2
      flight.nose = Math.atan((front - back) / WHEELS)
    } else {
      // It leaves the way the ramp points, slows down and hangs there, then drops, quicker and quicker, onto the drum.
      const [long, left] = [AIR - FALL, jump.at - time]
      const part = Math.min(1, (time - off) / long)
      const fall = Math.max(0, 1 - left / FALL)
      const steep = Math.max(3, (slope * knotAt(drive, off).speed * long) / (HANG - RAMP.height))
      flight.up = (RAMP.height + (HANG - RAMP.height) * (1 - (1 - part) ** steep)) * (1 - fall * fall)
      flight.nose = (Math.atan(slope) * (1 - 0.35 * part) + 0.03 * part) * (1 - fall) - 0.05 * fall
    }
  }
  if (!move) return { distance, speed, x: drive.lane * LANE, across: 0, lane: drive.lane, ...flight }
  const part = Math.min(1, Math.max(0, (time - begins(move)) / move.long))
  const wide = (move.to - move.from) * LANE
  return { distance, speed, x: move.from * LANE + wide * part * part * (3 - 2 * part), across: (wide * 6 * part * (1 - part)) / move.long, lane: part < 0.5 ? move.from : move.to, ...flight }
}

/** A title on two lines, as even as can be, the longer one first when it's the same: null for one word, or a half too long for its line. */
export function twoLines(title: string): [string, string] | null {
  const words = title.trim().split(/\s+/)
  const cuts = words.slice(1).map((_, i): [string, string] => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
  const longest = (cut: [string, string]) => Math.max(...cut.map((line) => line.length))
  const best = cuts.sort((a, b) => longest(a) - longest(b) || b[0].length - a[0].length)[0]
  return best && longest(best) <= 20 ? best : null
}

/** A light that swells, then fades, `since` seconds after its drum: never on at once, so that it doesn't flicker. */
const swell = (since: number, fade: number) => (since <= 0 || since > 8 * fade ? 0 : (1 - Math.exp(-since / 0.03)) * Math.exp(-since / fade))
/** How much the neon is lit by the last drums (0 to 1): most by those the car answers, never two closer than `GAP`; faintly by the others. */
export function driveGlow(drive: Drive, beat: DriveBeat | null, time: number): number {
  if (!beat) return 0
  let light = 0
  let [struck, air] = [0, 1]
  const strike = (since: number) => {
    if (since >= 0) struck = Math.max(struck, (1 - Math.exp(-since / 0.012)) * Math.exp(-since / 0.32))
  }
  for (const { at, beat, top } of drive.moves) {
    if (beat) light = Math.max(light, swell(time - at, 0.24))
    if (top === undefined) continue
    // All light goes low as the car hangs, then flares as it strikes the road, at once.
    if (time >= at) strike(time - at)
    else if (time > at - AIR) air = 0.2
  }
  const { bar, kicks } = beat.all
  for (const kick of kicks) light = Math.max(light, 0.25 * swell(bar === Infinity ? time - kick : (((time - kick) % bar) + bar) % bar, 0.25))
  // Full light is only for the road struck.
  return Math.max(struck, 0.7 * air * light * (0.45 + 0.55 * energyAt(beat.all, time)))
}

/** The waves of the road, sideways then up: how far (m), and how fast they come back (a metre). They never line up again. */
export const BENDS = [
  { by: 26, of: 0.0071 },
  { by: 9, of: 0.0173 },
]
export const HILLS = [{ by: 2.2, of: 0.0113 }]
/** How far the road has gone from straight ahead of the car, `ahead` metres on. */
export function roadBend(distance: number, ahead: number, waves = BENDS): number {
  return waves.reduce((sum, { by, of }) => sum + by * (Math.sin(of * (distance + ahead)) - Math.sin(of * distance) - of * ahead * Math.cos(of * distance)), 0)
}

function hslOf(color: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255) as [number, number, number]
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  const [l, d] = [(max + min) / 2, max - min]
  if (!d) return [0, 0, l]
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, d / (l > 0.5 ? 2 - max - min : max + min), l]
}
function hex(h: number, s: number, l: number): string {
  const part = (n: number) => {
    const k = (n + ((h % 1) + 1) * 12) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return `#${part(0)}${part(8)}${part(4)}`
}

/** Lithium's orange, and the accent the server gives artwork without a colour it can use (`DEFAULT_ACCENT`, palette.rs). */
const ORANGE = 0.085
const DEFAULT = hslOf('#e5a00d')[0]
export type DriveColors = { /** The road's edges, the gates. */ neon: string; /** The lamps, the ground's lines. */ second: string; sky: string; haze: string; sunTop: string; sunLow: string }
/**
 * The scene's colours, from the album's. Greens and reds are never the server's accent: it gives its
 * default one, and the background says what the cover is like. Without any colour, shades of Lithium's orange.
 */
export function driveColors(palette?: { background: string; accent: string } | null): DriveColors {
  let [hue, other] = [ORANGE, ORANGE - 0.035]
  if (palette) {
    const [accent] = hslOf(palette.accent)
    const [ground, much] = hslOf(palette.background)
    const colored = much >= 0.25
    const own = Math.abs(accent - DEFAULT) > 0.004
    if (own || colored) {
      hue = own ? accent : ground
      const far = Math.abs(((hue - ground + 1.5) % 1) - 0.5)
      other = colored && far > 0.06 ? ground : hue + 0.09
    }
  }
  return { neon: hex(hue, 0.9, 0.66), second: hex(other, 0.8, 0.66), sky: hex(other, 0.34, 0.17), haze: hex(other, 0.3, 0.4), sunTop: hex(hue, 0.8, 0.68), sunLow: hex(other, 0.8, 0.82) }
}
