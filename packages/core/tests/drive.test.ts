import { describe, expect, it } from 'vitest'
import type { Beat } from '../src/beat'
import { BLOCK, type Block, blockAt, CAR, DOORS, doorsAt, driveAt, driveBeat, driveColors, driveGlow, driveOn, FASTEST, LANE, newDrive, RAMP, roadBend, ROLL, SLOWEST, TRAFFIC, twoLines } from '../src/drive'

/** The same numbers at each run. */
function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
/** A song's drums: some even, some close together, with breaks. */
function song(seed: number, length = 60): Beat {
  const next = random(seed)
  const kicks: number[] = []
  for (let at = next(); at < length; at += next() < 0.03 ? 8 * next() : 0.1 + next() * 0.9) kicks.push(at)
  return { bar: Infinity, kicks, powers: kicks.map(() => (next() < 0.3 ? 0 : next())), snares: kicks.map(() => next() < 0.4), energies: kicks.map(next) }
}
/** Plays it at 60 frames a second; every block and lane change seen on the way, and each time the car touches a block then on the road. */
function play(beat: Beat | null, title = 'A song', length = 60, from = 0) {
  const drums = beat && driveBeat(beat)
  const drive = newDrive(title, from)
  const blocks = new Map<string, Block>()
  const moves = new Map<number, { beat: boolean; at: number; top?: number }>()
  const frames: (ReturnType<typeof driveAt> & { time: number })[] = []
  const touched: Block[] = []
  for (let time = from; time < from + length; time += 1 / 60) {
    driveOn(drive, drums, time)
    for (const block of drive.blocks) blocks.set(`${block.distance} ${block.lane} ${block.kind}`, block)
    for (const move of drive.moves) moves.set(move.at, move)
    const car = { ...driveAt(drive, time), time }
    frames.push(car)
    for (const block of drive.blocks) if (touches(car, block)) touched.push(block)
  }
  return { blocks: [...blocks.values()], moves: [...moves.values()], frames, touched }
}
const touches = (car: { distance: number; x: number; time: number }, block: Block) =>
  (!block.kind || block.kind === 'car') && Math.abs(car.distance - blockAt(block, car.time)) < (CAR.length + (block.kind ? TRAFFIC : BLOCK).length) / 2 - 0.01 && Math.abs(car.x - block.lane * LANE) < (CAR.width + (block.kind ? TRAFFIC : BLOCK).width) / 2
const SONGS = Array.from({ length: 40 }, (_, i) => song(i + 1))
/** Each of them played whole, once for all the tests: it takes a while on a busy machine. */
const plays = new Map<Beat | null, ReturnType<typeof play>>()
const played = (beat: Beat | null) => plays.get(beat) ?? plays.set(beat, play(beat)).get(beat)!
/** For the longest tests, ten songs in each: all at once, they pass the time limit on a busy machine. */
const TENS = [0, 10, 20, 30].map((from) => [from + 1, SONGS.slice(from, from + 10)] as const)

describe('the night drive', () => {
  it.each(TENS)('never touches a block, from the start or from anywhere in the song (ten from %i)', (first, songs) => {
    for (const [i, beat] of songs.entries())
      for (const from of [0, 21.3]) {
        const { blocks, touched } = play(beat, `song ${first - 1 + i}`, 38, from)
        expect(blocks.length).toBeGreaterThan(10)
        expect(touched).toEqual([])
      }
  })
  it('would touch one if it stayed in its lane: every block is in its way', () => {
    const beat = SONGS[0]!
    const { moves, blocks, frames } = played(beat)
    const first = moves.find((move) => move.beat)!
    const before = frames.filter((car) => car.time < first.at - 0.3).at(-1)!
    expect(blocks.some((block) => block.lane * LANE === before.x)).toBe(true)
  })
  it.each(TENS)('changes lane on the drums, not too often (ten from %i)', (_, songs) => {
    for (const beat of songs) {
      const { moves } = played(beat)
      const drums = new Set(beat.kicks)
      const on = moves.filter((move) => move.beat)
      expect(on.length).toBeGreaterThan(10)
      for (const { at } of on) expect(drums.has(at)).toBe(true)
      for (const [i, { at }] of on.slice(1).entries()) expect(at - on[i]!.at).toBeGreaterThan(0.59)
    }
  })
  it('is halfway between two lanes exactly on a drum', () => {
    const drums = driveBeat({ bar: Infinity, kicks: [2, 4, 6] })
    const drive = newDrive('x', 0)
    driveOn(drive, drums, 0)
    expect(Math.abs(driveAt(drive, 2).x)).toBeCloseTo(LANE / 2)
    expect(Math.abs(driveAt(drive, 4).x)).toBeCloseTo(LANE / 2)
  })
  it('crosses one lane or two, two only when quick', () => {
    const wide = (energy: number, every: number) => {
      const kicks = Array.from({ length: Math.floor(120 / every) }, (_, i) => i * every)
      const lanes = play({ bar: Infinity, kicks, energies: kicks.map(() => energy) }, 'x', 100).frames.map(({ lane }) => lane)
      return lanes.slice(1).map((lane, i) => Math.abs(lane - lanes[i]!)).filter(Boolean)
    }
    const quick = wide(1, 0.25)
    expect(quick.filter((lanes) => lanes === 2).length).toBeGreaterThan(quick.length * 0.1)
    expect(quick.filter((lanes) => lanes === 1).length).toBeGreaterThan(quick.length * 0.5)
    expect(new Set(wide(0.3, 0.95))).toEqual(new Set([1]))
  })
  it('always goes on, without a jump, within its speeds', () => {
    for (const beat of [...SONGS.slice(0, 10), null]) {
      const { frames } = played(beat)
      // The most and the least of each song: an `expect` for each frame takes far longer than the drive itself.
      const steps = frames.slice(1).map((car, i) => ({ gone: (car.distance - frames[i]!.distance) * 60, aside: Math.abs(car.x - frames[i]!.x), faster: Math.abs(car.speed - frames[i]!.speed) }))
      expect(Math.min(...steps.map(({ gone }) => gone))).toBeGreaterThan(SLOWEST - 0.1)
      expect(Math.max(...steps.map(({ gone }) => gone))).toBeLessThan(FASTEST + 0.1)
      // Two lanes at once, at most, in half a second.
      expect(Math.max(...steps.map(({ aside }) => aside))).toBeLessThan(0.33)
      // Nor does it speed up or brake at once.
      expect(Math.max(...steps.map(({ faster }) => faster))).toBeLessThan(0.6)
    }
  })
  it('goes from a song to the next, to a stop and on again without a jump, slowing down between two songs', () => {
    const [first, second] = [driveBeat({ bar: Infinity, kicks: Array.from({ length: 400 }, (_, i) => i / 4), energies: Array(400).fill(1) }), driveBeat(SONGS[1]!)]
    let drive = newDrive('one', 0)
    for (let time = 0; time < 20.2; time += 1 / 60) driveOn(drive, first, time)
    /** Goes on with another road from `was`, for `long` s; its speeds. */
    const on = (was: number, beat: typeof first | null, next: boolean, long: number, pace?: number) => {
      const before = driveAt(drive, was)
      drive = newDrive('two', 0, { drive, time: was }, next)
      const speeds: number[] = []
      for (let time = 0; time < long; time += 1 / 60) {
        driveOn(drive, beat, time, pace)
        speeds.push(driveAt(drive, time).speed)
      }
      expect(speeds[0]).toBeCloseTo(before.speed)
      expect(driveAt(drive, 0).distance).toBeGreaterThanOrEqual(0)
      for (const [i, speed] of speeds.slice(1).entries()) expect(Math.abs(speed - speeds[i]!)).toBeLessThan(1)
      return speeds
    }
    const quick = driveAt(drive, 20).speed
    expect(quick).toBeGreaterThan(40)
    expect(Math.min(...on(20, first, true, 12))).toBeLessThan(quick / 2)
    expect(driveAt(drive, 11.9).speed).toBeGreaterThan(40)
    // The song loads: it rolls, on an empty road.
    expect(on(11.9, null, false, 10, ROLL).at(-1)).toBeCloseTo(ROLL, 0)
    expect(drive.blocks).toEqual([])
    expect(on(9.9, second, true, 5).at(-1)).toBeGreaterThan(ROLL)
    expect(on(4.9, null, false, 6, 0).at(-1)).toBe(0)
  })
  it('stays on its road when another begins in the middle of a lane change', () => {
    const drums = driveBeat({ bar: Infinity, kicks: [2, 4, 6, 8, 10, 12] })
    const drive = newDrive('x', 0)
    driveOn(drive, drums, 0)
    const move = drive.moves[0]!
    expect(newDrive('y', 0, { drive, time: 0 }).lane).toBe(0)
    expect(newDrive('y', 0, { drive, time: move.at }).lane).toBe(move.to)
  })
  it.each(TENS)('leaves a lane free everywhere (ten from %i)', (_, songs) => {
    for (const beat of songs) {
      const { blocks } = played(beat)
      for (const { distance } of blocks) expect(new Set(blocks.filter((other) => !other.kind && Math.abs(other.distance - distance) < CAR.length).map(({ lane }) => lane)).size).toBeLessThan(3)
    }
  })
  it('goes slowly in calm music, and quickly in nervous music', () => {
    const speed = (every: number, energy: number) => {
      const kicks = Array.from({ length: Math.floor(60 / every) }, (_, i) => i * every)
      const { frames } = play({ bar: Infinity, kicks, energies: kicks.map(() => energy) }, 'x', 40)
      return frames.at(-1)!.speed
    }
    const [ballad, pop, metal] = [speed(0.95, 0.6), speed(0.5, 0.8), speed(0.22, 1)]
    expect(ballad).toBeLessThan(FASTEST / 2)
    expect(pop).toBeGreaterThan(ballad * 1.15)
    expect(metal).toBeGreaterThan(pop * 1.25)
    // The same song, in a quiet part then in its main one.
    expect(speed(0.4, 1)).toBeGreaterThan(speed(0.4, 0) * 1.3)
  })
  it('slows down in a break without drums', () => {
    const kicks = Array.from({ length: 200 }, (_, i) => i * 0.25).filter((at) => at < 20 || at > 40)
    const { frames } = play({ bar: Infinity, kicks }, 'x', 45)
    const at = (time: number) => frames.find((car) => car.time >= time)!.speed
    expect(at(32)).toBeLessThan(at(15) / 2)
  })
  it('shows its blocks from far away when the whole song is known', () => {
    const beat = driveBeat(SONGS[1]!)
    const drive = newDrive('x', 0)
    const seen = new Set<Block>()
    for (let time = 0; time < 50; time += 1 / 60) {
      driveOn(drive, beat, time)
      const { distance } = driveAt(drive, time)
      for (const block of drive.blocks) {
        if (time > 0.1 && !seen.has(block)) expect(block.distance - distance).toBeGreaterThan(180)
        seen.add(block)
      }
    }
  })
  it('jumps off a ramp now and then', () => {
    // (They share the road with arrows and doors.)
    expect(SONGS.flatMap((beat) => played(beat).moves.filter((move) => move.top !== undefined)).length).toBeGreaterThan(SONGS.length * 1.5)
  })
  it.each(TENS)('jumps where the song is strong, and hits the road again on a hard drum (ten from %i)', (_, songs) => {
    for (const beat of songs) {
      const { moves, blocks, frames } = played(beat)
      const jumps = moves.filter((move) => move.top !== undefined)
      expect(blocks.filter((block) => block.kind === 'ramp').length).toBe(jumps.length)
      for (const [i, { at }] of jumps.entries()) {
        const drum = beat.kicks.indexOf(at)
        expect(beat.energies![drum]).toBeGreaterThanOrEqual(0.7)
        expect(beat.powers![drum]).toBeGreaterThan(0)
        if (i) expect(at - jumps[i - 1]!.at).toBeGreaterThanOrEqual(8)
        const near = frames.filter(({ time }) => time > at - 0.65 && time < at)
        expect(Math.max(...near.map(({ up }) => up))).toBeGreaterThan(2.5)
        // It hangs up there until just before, then drops.
        expect(near.filter(({ time }) => time > at - 0.4 && time < at - 0.17).every(({ up }) => up > 2.4)).toBe(true)
        for (const { up, across } of near) {
          expect(up).toBeGreaterThan(0)
          expect(across).toBe(0)
        }
        // From the ramp's foot to the road: a second at most.
        const flight = frames.filter(({ time, up }) => time > at - 2 && time < at && up > 0)
        expect(flight.length / 60).toBeLessThan(1)
        const after = frames.find(({ time }) => time >= at)
        if (after) expect([after.up, after.landed < 0.02]).toEqual([0, true])
      }
      for (const block of blocks.filter((block) => block.kind === 'ramp')) {
        // It's in its lane as it climbs it, never through it, and it's off it at the top.
        const on = frames.filter((car) => Math.abs(car.distance - block.distance) < RAMP.length / 2)
        for (const car of on) {
          expect(car.x).toBeCloseTo(block.lane * LANE)
          expect(car.up).toBeGreaterThanOrEqual((RAMP.height * (car.distance - block.distance + RAMP.length / 2)) / RAMP.length - 0.01)
        }
      }
      // Up and down without a jolt.
      expect(Math.max(...frames.slice(1).map((car, i) => Math.abs(car.up - frames[i]!.up)))).toBeLessThan(0.7)
    }
  })
  it('lands on bass drums, never on a snare or beside a harder one', () => {
    const kicks = Array.from({ length: 120 }, (_, i) => i / 2)
    const beat = { bar: Infinity, kicks, powers: kicks.map((_, i) => (i % 4 === 0 ? 0.9 : i % 2 ? 1 : 0.8)), snares: kicks.map((_, i) => i % 2 === 1), energies: kicks.map(() => 1) }
    const landings = play(beat, 'x', 55).moves.filter((move) => move.top !== undefined)
    expect(landings.length).toBeGreaterThan(3)
    for (const { at } of landings) expect(at % 2).toBe(0)
  })
  it('goes dark as the car hangs, and flares as it lands', () => {
    const drums = driveBeat({ bar: Infinity, kicks: Array.from({ length: 80 }, (_, i) => i / 2), powers: Array(80).fill(1), energies: Array(80).fill(1) })
    const drive = newDrive('x', 0)
    for (let time = 0; time < 20; time += 1 / 60) {
      driveOn(drive, drums, time)
      const jump = drive.moves.find((move) => move.top !== undefined && move.at < time - 0.05)
      if (!jump) continue
      expect(driveGlow(drive, drums, jump.at - 0.05)).toBeLessThan(0.2)
      expect(driveGlow(drive, drums, jump.at + 0.03)).toBeGreaterThan(0.8)
      return
    }
    throw new Error('no jump')
  })
  it('has all the rest on time: arrows, doors, cars', () => {
    const seen = new Map<string, number>()
    for (const [i, beat] of SONGS.entries()) {
      const { blocks, frames } = play(beat, `song ${i}`)
      const drums = new Set(beat.kicks)
      const at = (time: number) => frames.find((car) => car.time >= time)
      for (const block of blocks) {
        seen.set(block.kind ?? 'block', (seen.get(block.kind ?? 'block') ?? 0) + 1)
        if (block.kind === 'doors') {
          expect(drums.has(block.at!)).toBe(true)
          const car = at(block.at!)
          if (!car) continue
          // Its nose is there on the drum.
          expect(Math.abs(block.distance - car.distance - CAR.length / 2)).toBeLessThan(1.6)
        }
        if (block.kind === 'doors') {
          expect(drums.has(block.first!)).toBe(true)
          // All the way through, it's between them.
          for (const car of frames.filter((car) => Math.abs(car.distance - block.distance) < CAR.length / 2 + 0.5)) expect(Math.abs(car.x - block.x!) + CAR.width / 2).toBeLessThan(doorsAt(block, car.time) / 2)
          expect([doorsAt(block, 0), doorsAt(block, block.at!)]).toEqual([DOORS.open, DOORS.narrow])
        }
        // A slower car goes through nothing where it can be seen.
        if (block.kind === 'car') {
          const shown = frames.filter(({ distance, time }) => blockAt(block, time) - distance > 0 && blockAt(block, time) - distance < 90)
          for (const other of blocks)
            if (other !== block && other.kind !== 'boost' && (other.lane === block.lane || other.kind === 'doors'))
              expect(Math.min(...shown.map(({ time }) => Math.abs(blockAt(block, time) - blockAt(other, time))))).toBeGreaterThan(2)
        }
      }
    }
    for (const kind of ['block', 'ramp', 'car', 'boost', 'doors']) expect([kind, (seen.get(kind) ?? 0) > 10]).toEqual([kind, true])
  }, 20_000)
  it('is sped up to where the song sets off', () => {
    const kicks = Array.from({ length: 160 }, (_, i) => i / 2)
    const drums = driveBeat({ bar: Infinity, kicks, powers: kicks.map(() => 0.8), energies: kicks.map((at) => (at < 30 ? 0.6 : 1)) })
    expect(drums.starts).toContain(30)
    expect(drums.speed(28.5)).toBeGreaterThan(drums.speed(26))
  })
  it('has no arrows where the song is calm: weak drums, few of them, or a break', () => {
    const arrows = (kicks: number[], energy: (at: number) => number) => driveBeat({ bar: Infinity, kicks, powers: kicks.map(() => 0.8), energies: kicks.map(energy) }).starts.map((at) => at - 2.6)
    const even = Array.from({ length: 160 }, (_, i) => i / 2)
    const weak = arrows(even, (at) => (at < 30 ? 0.2 : 1))
    const few = arrows(even.filter((at) => at >= 30 || at % 2 === 0), () => 1)
    const silent = arrows(even.filter((at) => at < 15 || at >= 30), () => 1).filter((at) => at > 15)
    for (const found of [weak, few, silent]) {
      expect(found.length).toBeGreaterThan(0)
      for (const at of found) expect(at).toBeGreaterThan(30)
    }
  })
  it('puts a title on two even lines when they fit', () => {
    expect(twoLines('Falling Away From Me')).toEqual(['Falling Away', 'From Me'])
    expect(twoLines('One')).toBeNull()
    expect(twoLines('A title which goes on for much longer than two lines hold')).toBeNull()
  })
  it('stays on the road in quiet music', () => {
    const beat = SONGS[0]!
    expect(play({ ...beat, energies: beat.kicks.map(() => 0.5) }).blocks.some((block) => block.kind === 'ramp')).toBe(false)
  })
  it('is the same for the same song', () => {
    expect(play(SONGS[3]!, 'One').blocks).toEqual(play(SONGS[3]!, 'One').blocks)
    expect(play(SONGS[3]!, 'One').blocks).not.toEqual(play(SONGS[3]!, 'Two').blocks)
  })
  it('changes lane now and then on an empty road without drums', () => {
    const { blocks, moves } = play(null)
    expect(blocks).toEqual([])
    expect(moves.length).toBeGreaterThan(4)
    expect(moves.length).toBeLessThan(13)
  })
  it('takes the drums as soon as they are known, without a jump', () => {
    const drive = newDrive('x', 0)
    const beat = driveBeat({ bar: Infinity, kicks: Array.from({ length: 80 }, (_, i) => i / 2) })
    let before = 0
    for (let time = 0; time < 10; time += 1 / 60) {
      driveOn(drive, time < 1 ? null : beat, time)
      const { distance } = driveAt(drive, time)
      expect(distance - before).toBeLessThan(1)
      before = distance
    }
    expect(drive.blocks.length).toBeGreaterThan(0)
  })
  it('follows drums that repeat (a live station)', () => {
    const beat = { bar: 2, kicks: [10.1, 10.6, 11.1, 11.6] }
    const { moves, frames, blocks } = play(beat, 'x', 30, 12)
    for (const { at } of moves.filter((move) => move.beat)) expect(Math.abs(((at - 10.1 + 0.25) % 0.5) - 0.25)).toBeLessThan(1e-6)
    expect(moves.filter((move) => move.beat).length).toBeGreaterThan(20)
    for (const block of blocks) expect(frames.some((car) => touches(car, block))).toBe(false)
  })
  it('lights up in full less than twice a second, however quick the drums', () => {
    const beat = driveBeat({ bar: Infinity, kicks: Array.from({ length: 200 }, (_, i) => i / 8) })
    const drive = newDrive('x', 0)
    const lit: number[] = []
    let before = 0
    for (let time = 0; time < 20; time += 1 / 60) {
      driveOn(drive, beat, time)
      const glow = driveGlow(drive, beat, time)
      if (glow > 0.35 && before <= 0.35) lit.push(time)
      before = glow
    }
    expect(lit.length).toBeGreaterThan(10)
    for (const [i, at] of lit.slice(1).entries()) expect(at - lit[i]!).toBeGreaterThan(0.55)
  })
})

describe('the road', () => {
  it('starts straight ahead of the car', () => {
    for (const distance of [0, 500, 12345]) {
      expect(roadBend(distance, 0)).toBeCloseTo(0)
      expect(Math.abs(roadBend(distance, 1))).toBeLessThan(0.01)
    }
  })
})

describe('driveColors', () => {
  const hue = (color: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
    return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
  }
  it('is orange without a palette, or with one of a cover without colour', () => {
    expect(hue(driveColors().neon)).toBeGreaterThan(20)
    expect(hue(driveColors().neon)).toBeLessThan(40)
    expect(driveColors({ background: '#242424', accent: '#e5a00d' })).toEqual(driveColors())
  })
  it('takes the accent of the album', () => {
    expect(hue(driveColors({ background: '#08131a', accent: '#80c8ff' }).neon)).toBeCloseTo(hue('#80c8ff'), -1)
  })
  it('takes the colour of a red or a green cover from its background', () => {
    expect(Math.abs(hue(driveColors({ background: '#390e0e', accent: '#e5a00d' }).neon))).toBeLessThan(5)
    expect(hue(driveColors({ background: '#0e390e', accent: '#e5a00d' }).neon)).toBeCloseTo(120, -1)
  })
})
