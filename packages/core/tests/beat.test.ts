import { describe, expect, it } from 'vitest'
import { type Beat, createBeatFinder, paceToBeat } from '../src/beat'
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
  it('finds the tempo, and when the beats fall', () => {
    for (const bpm of [84, 100, 120, 128.3, 150]) {
      const beat = listen(kicks(60 / bpm, 0.13), 10).beat()!
      expect(60 / beat.period).toBeCloseTo(bpm, 0)
      expect(off(beat.at - 100, 60 / bpm, 0.13)).toBeLessThan(0.03)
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

describe('paceToBeat', () => {
  const beat: Beat = { period: 0.5, at: 100 }
  it('keeps its own speed without a beat', () => {
    expect(paceToBeat(12, 1.4, null, 100)).toBe(1)
  })
  it('gets to the next side on a beat, never too slow nor too fast', () => {
    for (let path = 0.01; path < BOUNCE.corner; path += 0.37) {
      const next = Math.min((Math.floor(path / BOUNCE.x) + 1) * BOUNCE.x, (Math.floor(path / BOUNCE.y) + 1) * BOUNCE.y)
      const left = next - path
      // Too near for any beat, or half of one.
      if (left < 0.17) continue
      const pace = paceToBeat(path, 1, beat, 100.2)
      expect(pace).toBeGreaterThanOrEqual(0.5)
      expect(pace).toBeLessThanOrEqual(2)
      // On a beat, or between two when the side is too near for one.
      expect(off(100.2 + left / pace, left < 1 ? 0.25 : 0.5, 100)).toBeLessThan(1e-6)
    }
  })
})
