import { describe, expect, it } from 'vitest'
import type { Beat } from '../src/beat'
import { BLOCK, type Block, CAR, driveAt, driveBeat, driveColors, driveGlow, driveOn, FASTEST, LANE, newDrive, roadBend, SLOWEST } from '../src/drive'

/** The same numbers at each run. */
function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
/** A song's drums: some even, some close together, with breaks. */
function song(seed: number, length = 60): Beat {
  const next = random(seed)
  const kicks: number[] = []
  for (let at = next(); at < length; at += next() < 0.03 ? 8 * next() : 0.1 + next() * 0.9) kicks.push(at)
  return { bar: Infinity, kicks, powers: kicks.map(() => (next() < 0.3 ? 0 : next())), energies: kicks.map(next) }
}
/** Plays it at 60 frames a second; every block and lane change seen on the way. */
function play(beat: Beat | null, title = 'A song', length = 60, from = 0) {
  const drums = beat && driveBeat(beat)
  const drive = newDrive(title, from)
  const blocks = new Map<string, Block>()
  const moves = new Map<number, { beat: boolean; at: number }>()
  const frames: (ReturnType<typeof driveAt> & { time: number })[] = []
  for (let time = from; time < from + length; time += 1 / 60) {
    driveOn(drive, drums, time)
    for (const block of drive.blocks) blocks.set(`${block.distance} ${block.lane}`, block)
    for (const move of drive.moves) moves.set(move.at, move)
    frames.push({ ...driveAt(drive, time), time })
  }
  return { blocks: [...blocks.values()], moves: [...moves.values()], frames }
}
const touches = (car: { distance: number; x: number }, block: Block) =>
  Math.abs(car.distance - block.distance) < (CAR.length + BLOCK.length) / 2 - 0.01 && Math.abs(car.x - block.lane * LANE) < (CAR.width + BLOCK.width) / 2
const SONGS = Array.from({ length: 40 }, (_, i) => song(i + 1))

describe('the night drive', () => {
  it('never touches a block, from the start or from anywhere in the song', () => {
    for (const [i, beat] of SONGS.entries())
      for (const from of [0, 21.3]) {
        const { frames, blocks } = play(beat, `song ${i}`, 38, from)
        expect(blocks.length).toBeGreaterThan(10)
        for (const block of blocks) expect(frames.filter((car) => touches(car, block))).toEqual([])
      }
  })
  it('would touch one if it stayed in its lane: every block is in its way', () => {
    const beat = SONGS[0]!
    const { moves, blocks, frames } = play(beat)
    const first = moves.find((move) => move.beat)!
    const before = frames.filter((car) => car.time < first.at - 0.3).at(-1)!
    expect(blocks.some((block) => block.lane * LANE === before.x)).toBe(true)
  })
  it('is halfway between two lanes exactly on a drum', () => {
    for (const beat of SONGS) {
      const { moves } = play(beat)
      const drums = new Set(beat.kicks)
      const on = moves.filter((move) => move.beat)
      expect(on.length).toBeGreaterThan(10)
      for (const { at } of on) expect(drums.has(at)).toBe(true)
      for (const [i, { at }] of on.slice(1).entries()) expect(at - on[i]!.at).toBeGreaterThan(0.59)
    }
    const drums = driveBeat({ bar: Infinity, kicks: [2, 3, 4] })
    const drive = newDrive('x', 0)
    driveOn(drive, drums, 0)
    expect(Math.abs(driveAt(drive, 2).x)).toBeCloseTo(LANE / 2)
    expect(Math.abs(driveAt(drive, 3).x)).toBeCloseTo(LANE / 2)
  })
  it('always goes on, without a jump, within its speeds', () => {
    for (const beat of [...SONGS.slice(0, 10), null]) {
      const { frames } = play(beat)
      for (const [i, car] of frames.slice(1).entries()) {
        const gone = (car.distance - frames[i]!.distance) * 60
        expect(gone).toBeGreaterThan(SLOWEST - 0.1)
        expect(gone).toBeLessThan(FASTEST + 0.1)
        expect(Math.abs(car.x - frames[i]!.x)).toBeLessThan(0.25)
      }
    }
  })
  it('leaves a lane free everywhere', () => {
    for (const beat of SONGS) {
      const { blocks } = play(beat)
      for (const { distance } of blocks) expect(new Set(blocks.filter((other) => Math.abs(other.distance - distance) < CAR.length).map(({ lane }) => lane)).size).toBeLessThan(3)
    }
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
    const beat = driveBeat({ bar: Infinity, kicks: Array.from({ length: 40 }, (_, i) => i / 2) })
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
      if (glow > 0.5 && before <= 0.5) lit.push(time)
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
