import { describe, expect, it } from 'vitest'
import { FLIGHT, flightAt, newWaves, SPECTRUM_BANDS, stepWaves, TRAIL, TRAIL_STEP, waveColors, wavesRest } from '../src'

const sound = (bass: number) => Array.from({ length: SPECTRUM_BANDS }, (_, band) => (band < 6 ? bass : 0))
const play = (waves: ReturnType<typeof newWaves>, seconds: number, bass: number, playing = true) => {
  for (let time = 0; time < seconds; time += 1 / 60) stepWaves(waves, sound(bass), 1 / 60, playing)
}

describe('the waves', () => {
  it('carry a drum from the front to the horizon, then lose it', () => {
    const waves = newWaves()
    play(waves, 0.1, 1)
    expect(Math.max(...waves.trail)).toBeGreaterThan(0.85)
    play(waves, 1.2, 0)
    const ridge = waves.trail.indexOf(Math.max(...waves.trail))
    expect(ridge * TRAIL_STEP).toBeGreaterThan(1.1)
    expect(ridge * TRAIL_STEP).toBeLessThan(1.4)
    play(waves, TRAIL * TRAIL_STEP, 0)
    expect(Math.max(...waves.trail)).toBe(0)
  })
  it('rise with a beat, not with a held bass', () => {
    const waves = newWaves()
    play(waves, 6, 0.6)
    expect(waves.trail[0]).toBeLessThan(0.1)
    play(waves, 0.05, 0.95)
    expect(waves.trail[0]).toBeGreaterThan(0.8)
  })
  it('send light with a snare, not with a bass drum, a hi-hat or a held chord', () => {
    const lit = (low: number, middle: number, high: number) => {
      const waves = newWaves()
      const bands = (l: number, m: number, h: number) => Array.from({ length: SPECTRUM_BANDS }, (_, b) => (b < 6 ? l : b < 16 ? 0.2 : b < 27 ? m : h))
      for (let i = 0; i < 300; i++) stepWaves(waves, bands(0.1, 0.1, 0.1), 1 / 60, true)
      for (let i = 0; i < 3; i++) stepWaves(waves, bands(low, middle, high), 1 / 60, true)
      return waves.light[0]!
    }
    expect(lit(0.1, 0.5, 0.5)).toBeGreaterThan(0.8)
    expect(lit(0.9, 0.13, 0.1)).toBeLessThan(0.1)
    expect(lit(0.1, 0.14, 0.6)).toBeLessThan(0.2)
    expect(lit(0.1, 0.1, 0.1)).toBeCloseTo(0, 5)
  })
  it('come to rest when paused, and not before', () => {
    const waves = newWaves()
    play(waves, 3, 0.8)
    expect(wavesRest(waves)).toBe(false)
    play(waves, 8, 0, false)
    expect(wavesRest(waves)).toBe(true)
  })
  it('fly fast over quick drums, slowly over a held chord, and change gently', () => {
    const fly = (every: number, seconds: number, waves = newWaves()) => {
      const from = waves.flown
      for (let time = 0; time < seconds; time += 1 / 60) stepWaves(waves, new Array<number>(SPECTRUM_BANDS).fill(every ? Math.exp(-5 * (time % every)) * 0.6 : 0.4), 1 / 60, true)
      return waves.flown - from
    }
    const waves = newWaves()
    fly(0, 10, waves)
    expect(waves.pace).toBeLessThan(0.05)
    const calm = fly(0, 10, waves)
    const [before] = [waves.pace, fly(0.4, 0.2, waves)]
    expect(waves.pace - before).toBeLessThan(0.35)
    fly(0.4, 10, waves)
    expect(fly(0.4, 10, waves)).toBeGreaterThan(4 * calm)
  })
  it('are the same sea again after a whole flight', () => {
    for (const [key, value] of Object.entries(flightAt(FLIGHT))) expect(value).toBeCloseTo(flightAt(0)[key as 'x'], 6)
  })
  it('never flash: the light takes its time', () => {
    const waves = newWaves()
    stepWaves(waves, new Array<number>(SPECTRUM_BANDS).fill(1), 0.1, true)
    expect(waves.level).toBeLessThan(0.15)
  })
})

describe('waveColors', () => {
  const hue = (color: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
    return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360
  }
  it('go from the album’s colour to its complementary one', () => {
    for (const palette of [null, { background: '#08131a', accent: '#80c8ff' }, { background: '#390e0e', accent: '#e5a00d' }]) {
      const { crest, far } = waveColors(palette)
      expect(Math.abs(((hue(far) - hue(crest) + 360) % 360) - 180)).toBeLessThan(4)
    }
    expect(Math.abs(hue(waveColors({ background: '#08131a', accent: '#80c8ff' }).crest) - hue('#80c8ff'))).toBeLessThan(5)
  })
})
