import { describe, expect, it } from 'vitest'
import { type Beat, BRIGHTEST, type Cage, cageAt, createBeatFinder, lightAt, lightPush, stepCage } from '../src/beat'
import { DRIFT } from '../src/noCover'

/** The bass of a kick drum that falls every `period` seconds from `first`, over a low rumble. */
const kicks = (period: number, first: number) => (t: number) => {
  const since = (((t - first) % period) + period) % period
  return 0.05 + 0.3 * (1 - Math.exp(-since / 0.008)) * Math.exp(-since / 0.12)
}
/** What the finder says after `seconds` of `level`, heard 60 times a second from 100 s on some clock. */
function listen(level: (t: number) => number, seconds: number) {
  const finder = createBeatFinder()
  for (let t = 0; t < seconds; t += 1 / 60) finder.hear(level(t), 100 + t)
  return finder
}
/** How far `time` is from the nearest beat (s). */
const off = (time: number, period: number, first: number) => {
  const beats = (time - first) / period
  return Math.abs(beats - Math.round(beats)) * period
}

describe('createBeatFinder', () => {
  it('finds how often the drums fall, and when', () => {
    for (const bpm of [64, 84, 100, 120, 128.3, 150, 174]) {
      const beat = listen(kicks(60 / bpm, 0.13), 10).beat()!
      // A bar holds one or more of them.
      expect((60 / beat.bar) * beat.kicks.length / bpm).toBeCloseTo(1, 1)
      for (const kick of beat.kicks) expect(off(kick - 100, 60 / bpm, 0.13)).toBeLessThan(0.03)
    }
  })
  it('says nothing before it has heard enough, nor without a beat', () => {
    expect(listen(kicks(0.5, 0), 4).beat()).toBeNull()
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    expect(listen(() => 0.1 + 0.1 * random(), 12).beat()).toBeNull()
    expect(listen((t) => 0.2 + 0.05 * Math.sin(t * 0.7), 12).beat()).toBeNull()
    expect(listen(() => 0, 12).beat()).toBeNull()
  })
  it('listens afresh after a gap', () => {
    const finder = listen(kicks(0.5, 0), 10)
    expect(finder.beat()).not.toBeNull()
    finder.hear(0.1, 113)
    expect(finder.beat()).toBeNull()
  })
})

describe('stepCage', () => {
  const FRAME = 1 / 60
  const steady: Beat = { bar: 0.5, kicks: [100] }
  const far = ({ x, y }: { x: number; y: number }) => Math.max(Math.abs(x), Math.abs(y))
  /** The mark at each frame from `start` to `end`, with the drums known at each time. */
  function walk(drums: (now: number) => Beat | null, start: number, end: number, cage: Cage = cageAt(12)) {
    const frames: (Cage & { now: number })[] = []
    for (let now = start; now < end; now += FRAME) frames.push({ ...(cage = stepCage(cage, drums(now), now, FRAME)), now })
    return frames
  }
  const touches = (frames: ReturnType<typeof walk>) => frames.filter((frame, i) => frame.hits > (frames[i - 1]?.hits ?? 0))

  it('is against a wall at every drum, uneven and quick ones too', () => {
    const kicks = [1, 1.13, 1.5, 2.4, 2.53, 2.66, 5.2, 5.4]
    const hits = touches(walk(() => ({ bar: Infinity, kicks }), 0.2, 6))
    expect(hits.length).toBe(kicks.length)
    hits.forEach((hit, i) => {
      expect(Math.abs(hit.now - kicks[i]!)).toBeLessThan(0.01)
      expect(far(hit)).toBe(1)
    })
    const long = touches(walk(() => steady, 100.2, 200))
    expect(long.length).toBe(199)
    for (const { now } of long) expect(off(now, 0.5, 100)).toBeLessThan(0.01)
  })
  it('never leaves the cage, nor hits the same wall twice in a row', () => {
    for (const bar of [0.09, 0.2, 0.45, 1, 3]) {
      const frames = walk(() => ({ bar, kicks: [100] }), 100, 160)
      for (const frame of frames) expect(far(frame)).toBeLessThanOrEqual(1 + 1e-9)
      const walls = touches(frames).map(({ x, y }) => (Math.abs(x) === 1 ? `x${x}` : `y${y}`))
      expect(new Set(walls).size).toBe(4)
      walls.forEach((wall, i) => expect(wall).not.toBe(walls[i - 1]))
    }
  })
  it('drifts about the middle without drums, and comes back to it between two far apart', () => {
    for (const frame of walk(() => null, 0, 60)) expect(far(frame)).toBeLessThanOrEqual(DRIFT)
    for (const frame of walk(() => ({ bar: Infinity, kicks: [1, 20] }), 0, 19.7)) if (frame.now > 1.65) expect(far(frame)).toBeLessThanOrEqual(DRIFT)
  })
  it('gathers speed until it hits', () => {
    const frames = walk(() => ({ bar: Infinity, kicks: [2] }), 0, 1.99).filter(({ now }) => now > 1.72)
    const steps = frames.slice(1).map((frame, i) => Math.hypot(frame.x - frames[i]!.x, frame.y - frames[i]!.y))
    expect(steps.at(-1)!).toBeGreaterThan(5 * steps[0]!)
  })
  it('never jumps as the drums change, on a seek or when the page was held up', () => {
    const known = (now: number): Beat | null => (now < 3 ? null : now < 6.1 ? { bar: 0.5, kicks: [3.2] } : now < 8.4 ? { bar: 0.7, kicks: [6.45] } : null)
    const frames = walk(known, 0, 12)
    // The fastest it's ever thrown afresh: 3 times the longest way (1.3 and 1.1) in 0.2 s.
    frames.slice(1).forEach((frame, i) => expect(Math.hypot(frame.x - frames[i]!.x, frame.y - frames[i]!.y)).toBeLessThan((3 * 1.7) / 0.2 / 60 + 0.01))
    const before = frames[250]!
    for (const [from, now] of [[-1, 40], [before.from, 40]] as const) {
      const after = stepCage({ ...before, from }, { bar: Infinity, kicks: [41] }, now, FRAME)
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.15)
      expect(after.aim).toBe(41)
    }
  })
  it('still hits the wall it is thrown at when the drums are lost on the way', () => {
    expect(touches(walk((now) => (now < 1.8 ? { bar: Infinity, kicks: [2] } : null), 0, 3)).length).toBe(1)
  })
  it('says which drum threw it, and which way it came', () => {
    const drums: Beat = { bar: Infinity, kicks: [1, 1.5, 2], powers: [0.1, 1, 0.4], snares: [false, true, false], energies: [0, 0.5, 1] }
    const hits = touches(walk(() => drums, 0.5, 2.1))
    expect(hits.map(({ drum }) => drum)).toEqual([{ power: 0.1, snare: false, energy: 0 }, { power: 1, snare: true, energy: 0.5 }, { power: 0.4, snare: false, energy: 1 }])
    for (const { x, y, way } of hits) expect(Math.abs(x) === 1 ? way.x * x : way.y * y).toBeGreaterThan(0)
  })
})

describe('lightPush', () => {
  it('is brighter and longer for a harder drum, larger and brighter for a snare', () => {
    const [soft, hard] = [0.1, 1].map((power) => lightPush({ power, snare: false, energy: 1 })) as [ReturnType<typeof lightPush>, ReturnType<typeof lightPush>]
    expect(hard.bright).toBeGreaterThan(1.8 * soft.bright)
    expect(hard.time).toBeGreaterThan(soft.time)
    const [snare, kick] = [true, false].map((snare) => lightPush({ power: 0.3, snare, energy: 1 })) as [typeof soft, typeof soft]
    expect(snare.size).toBeGreaterThan(2 * kick.size)
    expect(snare.bright).toBeGreaterThan(1.5 * kick.bright)
  })
  it('is as strong as the song is there', () => {
    for (const power of [0, 0.5, 1]) {
      const bright = [0, 0.5, 1].map((energy) => lightPush({ power, snare: false, energy }).bright) as [number, number, number]
      expect(bright[0]).toBeCloseTo(0.3 * bright[2])
      expect(bright[1]).toBeCloseTo(0.65 * bright[2])
    }
  })
  it('never glares, and is soft and short for quick drums', () => {
    for (const snare of [true, false, null]) {
      expect(lightPush({ power: 1, snare, energy: 1 }).bright).toBeLessThanOrEqual(BRIGHTEST)
      expect(lightPush({ power: 0, snare, energy: 1 }).bright).toBeLessThanOrEqual(0.6)
      expect(lightPush({ power: 0, snare, energy: 1 }).time).toBeLessThan(lightPush({ power: 0.05, snare, energy: 1 }).time)
    }
  })
})

describe('lightAt', () => {
  it('sends the light off at the speed of the logo, then slows it down', () => {
    for (const speed of [90, 1000, 9000]) {
      expect(lightAt(speed, 1, 1000, 0.001) / 0.001 / speed).toBeCloseTo(1, 1)
      const places = Array.from({ length: 21 }, (_, i) => lightAt(speed, 1, 1000, i / 20))
      places.forEach((place, i) => i && expect(place).toBeGreaterThanOrEqual(places[i - 1]!))
      expect(places.at(-1)!).toBeCloseTo(Math.min(speed / 2, 1000))
    }
    expect(lightAt(0, 1, 1000, 1)).toBe(0)
  })
})
