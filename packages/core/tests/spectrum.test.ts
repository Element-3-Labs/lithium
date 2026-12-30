import { describe, expect, it } from 'vitest'
import { bandFrequency, linePoints, type LineWay, newSpectrum, SPECTRUM_BANDS, spectrumAt, spectrumBands, spectrumRests, stepSpectrum, tremble } from '../src/spectrum'

const FRAME = 1 / 60
function run(seconds: number, levels: number[] | null, playing = true, from = newSpectrum()) {
  let s = from
  for (let t = 0; t < seconds; t += FRAME) s = stepSpectrum(s, levels, FRAME, playing)
  return s
}
const song = (loudness: number) => Array.from({ length: SPECTRUM_BANDS }, (_, i) => loudness * (i % 5 === 0 ? 1 : 0.2) * 0.95 ** i)
const loudest = (list: number[]) => list.indexOf(Math.max(...list))

describe('spectrumBands', () => {
  it('hears a pure tone in its own band, low or high', () => {
    for (const rate of [44_100, 48_000])
      for (const band of [6, 16, 30]) {
        const bins = new Float32Array(2048).fill(-120)
        bins[Math.round(bandFrequency(band) / (rate / 2 / 2048))] = -10
        const heard = spectrumBands(bins, rate)
        expect(loudest(heard)).toBe(band)
        expect(heard[band]).toBeCloseTo(10 ** -0.5)
      }
  })
  it('hears nothing in silence, and nothing above what the sound holds', () => {
    expect(spectrumBands(new Float32Array(2048).fill(-Infinity), 48_000).every((x) => x === 0)).toBe(true)
    expect(spectrumBands(new Float32Array(1024).fill(-20), 16_000).at(-1)).toBe(0)
  })
})

describe('stepSpectrum', () => {
  it('moves alike for a quiet song and a loud one', () => {
    const quiet = run(2, song(0.02)).heights
    run(2, song(0.8)).heights.forEach((height, i) => expect(height).toBeCloseTo(quiet[i]!, 2))
    expect(Math.max(...quiet)).toBeGreaterThan(0.9)
  })
  it('stays between 0 and 1, whatever it is given', () => {
    for (const height of run(1, [NaN, Infinity, -1, ...song(3)].slice(0, SPECTRUM_BANDS)).heights) {
      expect(height).toBeGreaterThanOrEqual(0)
      expect(height).toBeLessThanOrEqual(1)
    }
  })
  it('stays flat in silence', () => expect(spectrumRests(run(1, song(0)))).toBe(true))
  it('rises faster than it falls', () => {
    const full = run(2, song(0.5))
    const most = full.heights[0]!
    expect(run(0.1, song(0.5)).heights[0]!).toBeGreaterThan(0.9 * most)
    expect(run(0.1, song(0), true, full).heights[0]!).toBeGreaterThan(0.5 * most)
  })
  it('waves calmly and slowly when the song can’t be heard', () => {
    const wave = run(4, null)
    const later = run(FRAME, null, true, wave)
    expect(Math.max(...wave.heights)).toBeLessThan(0.45)
    expect(Math.min(...wave.heights)).toBeGreaterThan(0)
    wave.heights.forEach((height, i) => expect(Math.abs(later.heights[i]! - height)).toBeLessThan(0.01))
    expect(Math.abs(run(1.5, null, true, wave).heights[4]! - wave.heights[4]!)).toBeGreaterThan(0.02)
  })
  it('eases flat when paused, then rests', () => {
    const playing = run(1, song(0.5))
    expect(spectrumRests(playing)).toBe(false)
    expect(run(FRAME, song(0.5), false, playing).heights[0]).toBeGreaterThan(0.8 * playing.heights[0]!)
    expect(spectrumRests(run(1.5, song(0.5), false, playing))).toBe(true)
  })
})

const ys = (points: number[]) => points.filter((_, i) => i % 2)
const xs = (points: number[]) => points.filter((_, i) => i % 2 === 0)
const full = { heights: new Array<number>(SPECTRUM_BANDS).fill(1), time: 1.3 }
const wide: LineWay = { y: 400, start: 0, join: 640, handle: 800, high: 200 }

describe('spectrumAt', () => {
  it('goes through each band without a step, between 0 and 1', () => {
    const heights = Array.from({ length: SPECTRUM_BANDS }, (_, i) => (i % 3 ? 0 : 1))
    const at = Array.from({ length: 3000 }, (_, i) => spectrumAt(heights, i / 3000))
    expect(spectrumAt(heights, 3 / 31)).toBeCloseTo(1)
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...at)).toBeLessThanOrEqual(1)
    for (let i = 1; i < at.length; i++) expect(Math.abs(at[i]! - at[i - 1]!)).toBeLessThan(0.03)
  })
})

describe('linePoints', () => {
  it('goes from the edge to the handle, up to its height, flat from the seekbar on', () => {
    const points = linePoints(wide, full, null)
    expect(points.slice(0, 2)).toEqual([0, 200])
    expect(points.slice(-2)).toEqual([800, 400])
    expect(Math.min(...ys(points))).toBe(200)
    xs(points).forEach((x, i) => x >= 640 && expect(ys(points)[i]).toBe(400))
    expect(spectrumAt(full.heights, 0.995)).toBeLessThan(0.01)
  })
  it('trembles along the whole line with the current, but not at the handle', () => {
    const points = linePoints(wide, full, { seed: 1 })
    const bar = ys(points).filter((_, i) => xs(points)[i]! >= 640 && xs(points)[i]! < 780)
    expect(new Set(bar).size).toBeGreaterThan(20)
    expect(Math.max(...bar.map((y) => Math.abs(y - 400)))).toBeLessThanOrEqual(11)
    expect(points.slice(-2)).toEqual([800, 400])
  })
  it('crosses an upright phone, then turns down into the seekbar without a gap', () => {
    const points = linePoints({ y: 400, start: 390, join: 20, handle: 120, high: 90, over: { top: 200, left: 8, round: 12 } }, full, null)
    expect(points.slice(0, 2)).toEqual([390, 110])
    expect(points.slice(-2)).toEqual([120, 400])
    expect(Math.min(...xs(points))).toBeGreaterThanOrEqual(7.99)
    const [x, y] = [xs(points), ys(points)]
    // Steep where it rises, never cut; on the turn and the bar, point after point.
    for (let i = 1; i < x.length; i++) if (y[i]! > 201) expect(Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!)).toBeLessThan(7)
  })
  it('keeps the current in one piece around the corners, and off the title', () => {
    for (let time = 0; time < 5; time += 0.13) {
      const points = linePoints({ y: 400, start: 390, join: 20, handle: 300, high: 0, over: { top: 200, left: 8, round: 12 } }, { ...full, time }, { seed: 2, push: 1.6 })
      const [x, y] = [xs(points), ys(points)]
      for (let i = 1; i < x.length; i++) expect(Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!)).toBeLessThan(9)
      x.forEach((at, i) => y[i]! > 225 && y[i]! < 380 && expect(at).toBeLessThan(15))
    }
  })
  it('with nothing before the seekbar (the lyrics are there), starts steady on it', () => {
    for (let time = 0; time < 5; time += 0.13) expect(linePoints({ ...wide, start: 640 }, { ...full, time }, { seed: 2 }).slice(0, 2)).toEqual([640, 400])
  })
  it('only goes to the handle at the very start of the song', () => expect(linePoints({ ...wide, handle: 640 }, full, null).slice(-2)).toEqual([640, 400]))
})

describe('tremble', () => {
  it('stays within its bounds, and differs from one strand to the next', () => {
    const at = (seed: number) => Array.from({ length: 500 }, (_, i) => tremble(i * 3, 2, seed))
    expect(Math.max(...at(1).map(Math.abs))).toBeLessThanOrEqual(1)
    expect(at(1)).not.toEqual(at(2))
  })
})
