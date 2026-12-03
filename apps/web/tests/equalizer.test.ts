import { describe, expect, it } from 'vitest'
import { curveFor, FLAT, MAX_GAIN, OFF, PRESETS, styleMatches, type Equalizer } from '../src/lib/equalizer'

const rock = PRESETS.find((p) => p.id === 'rock')!
const bass = PRESETS.find((p) => p.id === 'bass-boost')!
const on: Equalizer = { ...OFF, enabled: true, preset: 'rock' }

describe('styleMatches', () => {
  it('matches a genre, or its words within one', () => {
    expect(styleMatches('Rock', ['rock'])).toBe(true)
    expect(styleMatches('rock', ['Hard Rock'])).toBe(true)
    expect(styleMatches('hip hop', ['Hip-Hop'])).toBe(true)
    expect(styleMatches('R&B', ['Contemporary R&B'])).toBe(true)
  })
  it('doesn’t match part of a word, or nothing', () => {
    expect(styleMatches('rock', ['Rockabilly'])).toBe(false)
    expect(styleMatches('rock', [])).toBe(false)
    expect(styleMatches(' ', ['Rock'])).toBe(false)
  })
})

describe('curveFor', () => {
  it('is flat when off', () => {
    expect(curveFor({ ...on, enabled: false }, ['Rock'])).toEqual(FLAT)
  })
  it('takes the first style that matches, else the preset for all music', () => {
    const eq: Equalizer = { ...on, styles: [{ genre: 'Hip hop', preset: 'bass-boost' }, { genre: 'rap', preset: 'flat' }] }
    expect(curveFor(eq, ['Hip-Hop', 'Rap'])).toMatchObject({ bands: bass.bands, preamp: bass.preamp })
    expect(curveFor(eq, ['Jazz'])).toMatchObject({ bands: rock.bands, preamp: rock.preamp })
  })
  it('plays a curve of the person’s own, and their unsaved one', () => {
    const eq: Equalizer = { ...on, preset: 'custom', bands: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], preamp: -3, custom: [{ id: 'night', name: 'Night', bands: [-1, -1, 0, 0, 0, 0, 0, 0, -1, -1], preamp: 0 }], styles: [{ genre: 'jazz', preset: 'night' }] }
    expect(curveFor(eq, [])).toEqual({ bands: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], preamp: -3 })
    expect(curveFor(eq, ['Jazz']).bands).toEqual([-1, -1, 0, 0, 0, 0, 0, 0, -1, -1])
  })
})

describe('presets', () => {
  it('stay within range, with ten bands, and never boost past 0 dB overall', () => {
    for (const preset of PRESETS) {
      expect(preset.bands).toHaveLength(10)
      for (const gain of [...preset.bands, preset.preamp]) expect(Math.abs(gain)).toBeLessThanOrEqual(MAX_GAIN)
      expect(Math.max(...preset.bands) + preset.preamp).toBeLessThanOrEqual(2)
    }
  })
})
