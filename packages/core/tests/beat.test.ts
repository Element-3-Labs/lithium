import { describe, expect, it } from 'vitest'
import { type Beat, type Bounce, bounceToBeat, createBeatFinder, lightAt, lightPush } from '../src/beat'
import { BOUNCE } from '../src/noCover'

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

describe('bounceToBeat', () => {
  const beat: Beat = { bar: 0.5, kicks: [100] }
  const start: Bounce = { path: 23.4, from: -1, aim: 0, pace: 1, power: 0.5, snare: false }
  const sides = (path: number) => Math.floor(path / BOUNCE.x + 1e-6) + Math.floor(path / BOUNCE.y + 1e-6)
  /** When it touches a side, and how far it goes at each frame. */
  function walk(drums: Beat, from: number, to: number) {
    let bounce = start
    const touches: number[] = []
    const steps: { now: number; far: number }[] = []
    for (let now = from; now < to; now += 1 / 60) {
      const then = bounceToBeat(bounce, drums, now, 1 / 60)
      expect(then.path).toBeGreaterThan(bounce.path)
      steps.push({ now, far: then.path - bounce.path })
      if (sides(then.path) !== sides(bounce.path)) touches.push(now)
      bounce = then
    }
    return { touches, steps }
  }
  it('touches a side at every drum, whatever the way to the next', () => {
    const { touches } = walk(beat, 100.2, 200)
    expect(touches.length).toBe(199)
    for (const at of touches) expect(off(at, 0.5, 100)).toBeLessThan(0.01)
  })
  it('follows the drums of a whole song, uneven and quick', () => {
    const kicks = [1, 1.13, 1.5, 2.4, 2.53, 2.66, 5.2, 5.4]
    const { touches } = walk({ bar: Infinity, kicks }, 0.2, 5.45)
    expect(touches.length).toBe(kicks.length)
    touches.forEach((at, i) => expect(Math.abs(at - kicks[i]!)).toBeLessThan(0.01))
  })
  it('goes at its own speed in a break, and is on time for the drum that ends it', () => {
    const { touches, steps } = walk({ bar: Infinity, kicks: [1, 20, 20.5] }, 0.5, 21)
    for (const drum of [1, 20, 20.5]) expect(Math.min(...touches.map((at) => Math.abs(at - drum)))).toBeLessThan(0.01)
    for (const { now, far } of steps) if (now > 1.1 && now < 10) expect(far).toBeCloseTo(1 / 60)
  })
  it('never changes its mind between two sides', () => {
    // The drums heard change on the way: it still arrives when it was to.
    let bounce: Bounce = { path: 0, from: 100, aim: 100.5, pace: 1, power: 0.5, snare: false }
    for (let now = 100 + 1 / 60; now < 100.47; now += 1 / 60) {
      bounce = bounceToBeat(bounce, now < 100.2 ? beat : { bar: Infinity, kicks: now < 100.3 ? [100.35] : [] }, now, 1 / 60)
      expect(bounce.aim).toBeCloseTo(100.5)
    }
  })
  it('leaves a side slowly, and hits the next at its fastest', () => {
    // From a corner, across the whole square.
    let bounce: Bounce = { path: 0, from: 100, aim: 100.5, pace: 1, power: 0.5, snare: false }
    const steps: number[] = []
    for (let now = 100 + 1 / 60; now < 100.49; now += 1 / 60) {
      const then = bounceToBeat(bounce, beat, now, 1 / 60)
      steps.push(then.path - bounce.path)
      bounce = then
    }
    expect(steps.at(-1)!).toBeGreaterThan(3 * steps[0]!)
    // Halfway in time, it's well short of half of the way; the last frame is no jump.
    expect(steps.slice(0, 15).reduce((a, b) => a + b, 0) / BOUNCE.y).toBeLessThan(0.35)
    expect(BOUNCE.y - bounce.path).toBeLessThan(1.5 * steps.at(-1)!)
  })
  it('says how fast it came to a side, and pushes the light as much', () => {
    // Across the whole square (4.16 s at its own speed) in half a second.
    let bounce: Bounce = { path: 0, from: 100, aim: 100.5, pace: 1, power: 0.5, snare: false }
    for (let now = 100 + 1 / 60; bounce.aim === 100.5; now += 1 / 60) bounce = bounceToBeat(bounce, beat, now, 1 / 60)
    expect(bounce.pace).toBeCloseTo((2.3 * BOUNCE.y) / 0.5)
    const usual = (pace: number) => lightPush({ pace, power: 0.5, snare: null })
    expect(usual(1)).toEqual({ time: 1, bright: 1, rise: 0.1, size: 1 })
    // Brighter, and at once; never so much that it glares.
    expect(usual(12).bright).toBeGreaterThan(1.7)
    expect(usual(12).rise * usual(12).time).toBeLessThan(0.02)
    expect(lightPush({ pace: 50, power: 1, snare: true }).bright).toBeLessThanOrEqual(1.8)
    // A snare's stands out from a bass drum's.
    const [snare, kick] = [true, false].map((snare) => lightPush({ pace: 3, power: 0.5, snare })) as [ReturnType<typeof usual>, ReturnType<typeof usual>]
    expect(snare.size).toBeGreaterThan(2 * kick.size)
    expect(snare.bright).toBeGreaterThan(1.5 * kick.bright)
  })
  it('sends the light off at the speed of the logo, then slows it down', () => {
    for (const speed of [90, 1000, 9000]) {
      expect(lightAt(speed, 1, 1000, 0.001) / 0.001 / speed).toBeCloseTo(1, 1)
      const places = Array.from({ length: 21 }, (_, i) => lightAt(speed, 1, 1000, i / 20))
      places.forEach((place, i) => i && expect(place).toBeGreaterThanOrEqual(places[i - 1]!))
      expect(places.at(-1)!).toBeCloseTo(Math.min(speed / 2, 1000))
    }
    expect(lightAt(0, 1, 1000, 1)).toBe(0)
  })
  it('knows how hard the drum it touched a side on hits, and lights as much', () => {
    const drums: Beat = { bar: Infinity, kicks: [1, 1.5, 2], powers: [0.1, 1, 0.4], snares: [false, true, false] }
    let bounce = { ...start, path: 23.4 }
    const powers: number[] = []
    const snares: Bounce['snare'][] = []
    for (let now = 0.5; now < 2.1; now += 1 / 60) {
      const then = bounceToBeat(bounce, drums, now, 1 / 60)
      if (sides(then.path) !== sides(bounce.path)) (powers.push(then.power), snares.push(then.snare))
      bounce = then
    }
    expect(powers).toEqual([0.1, 1, 0.4])
    expect(snares).toEqual([false, true, false])
    const light = (power: number) => lightPush({ pace: 3, power, snare: false })
    expect(light(1).bright).toBeGreaterThan(2.5 * light(0.1).bright)
    expect(light(1).time).toBeGreaterThan(light(0.1).time)
    // Too soon after another: soft however fast, and over sooner.
    for (const snare of [true, false, null]) expect(lightPush({ pace: 50, power: 0, snare }).bright).toBeLessThanOrEqual(0.6)
    expect(light(0).bright).toBeGreaterThan(0.5)
    expect(light(0).time).toBeLessThan(light(0.1).time)
  })
  it('sets off at once when the first drum is a while away, and touches a side on it', () => {
    // A side is 1.56 s away: the drum, 3 s.
    let bounce = start
    const drums: Beat = { bar: Infinity, kicks: [3] }
    for (let now = 1 / 60; now < 1; now += 1 / 60) bounce = bounceToBeat(bounce, drums, now, 1 / 60)
    expect(bounce.path - start.path).toBeCloseTo(1, 1)
    for (let now = 1; now < 2.9; now += 1 / 60) bounce = bounceToBeat(bounce, drums, now, 1 / 60)
    expect(bounce.aim).toBe(3)
  })
  it('goes on after the page was held up', () => {
    const { aim } = bounceToBeat({ path: 10, from: 100, aim: 100.5, pace: 1, power: 0.5, snare: false }, beat, 107.2, 0.05)
    expect(aim).toBeCloseTo(107.5)
  })
})
