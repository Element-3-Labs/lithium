import { describe, expect, it } from 'vitest'
import { curveFor, equalizerChoice, FLAT, genrePreset, isFlat, MAX_GAIN, OFF, PRESETS, styleMatches, type Equalizer, equalizerPicks, pickEqualizer, toggleEqualizer } from '../src/equalizer'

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

describe('genre presets', () => {
  const pick = (id: string) => PRESETS.find((p) => p.id === id)!
  const curveOf = (id: string) => ({ bands: pick(id).bands, preamp: pick(id).preamp })
  const jazzForAll: Equalizer = { ...OFF, enabled: true, preset: 'jazz' }

  it('find the built-in preset of a song’s main genre', () => {
    expect(genrePreset(['Hard Rock'])).toBe('rock')
    expect(genrePreset(['Hip-Hop'])).toBe('hip-hop')
    expect(genrePreset(['Rap'])).toBe('hip-hop')
    expect(genrePreset(['Pop', 'Rock'])).toBe('pop')
    expect(genrePreset(['Rock', 'Pop'])).toBe('rock')
    expect(genrePreset(['Other'])).toBeUndefined()
  })
  it('know compound and French genres, the last word leading', () => {
    expect(genrePreset(['dance-pop'])).toBe('pop')
    expect(genrePreset(['Electropop'])).toBe('pop')
    expect(genrePreset(['New Wave'])).toBe('pop')
    expect(genrePreset(['progressive house'])).toBe('electronic')
    expect(genrePreset(['alternative hip hop'])).toBe('hip-hop')
    expect(genrePreset(['drum and bass'])).toBe('electronic')
    expect(genrePreset(['rhythm and blues'])).toBe('rnb')
    expect(genrePreset(['Alternatif et indé'])).toBe('rock')
    expect(genrePreset(['Comédie musicale'])).toBe('pop')
    expect(genrePreset(['Humour'])).toBe('vocal')
  })
  it('fall back on the album’s and artist’s genres when the song’s own name none', () => {
    const presets: Equalizer = { ...jazzForAll, genre_presets: true }
    expect(equalizerChoice(presets, ['Other'], ['electro', 'dance-pop'])).toMatchObject({ id: 'electronic', why: 'genre' })
    expect(equalizerChoice(presets, ['Rock'], ['electro'])).toMatchObject({ id: 'rock' })
    expect(equalizerChoice(presets, ['Other'], ['Other'])).toMatchObject({ id: 'jazz', why: 'all' })
    expect(equalizerChoice({ ...presets, styles: [{ genre: 'house', preset: 'bass-boost' }] }, ['Other'], ['house'])).toMatchObject({ id: 'bass-boost', why: 'style' })
  })
  it('apply only when ticked, after the person’s styles and before the preset for all music', () => {
    expect(curveFor(jazzForAll, ['Hard Rock'])).toMatchObject(curveOf('jazz'))
    const ticked: Equalizer = { ...jazzForAll, genre_presets: true }
    expect(curveFor(ticked, ['Hard Rock'])).toMatchObject(curveOf('rock'))
    expect(curveFor(ticked, ['Other'])).toMatchObject(curveOf('jazz'))
    const withStyle: Equalizer = { ...ticked, styles: [{ genre: 'Rock', preset: 'bass-boost' }] }
    expect(curveFor(withStyle, ['Hard Rock'])).toMatchObject(curveOf('bass-boost'))
  })
})

describe('equalizerChoice', () => {
  it('says which preset plays, and why', () => {
    const eq: Equalizer = { ...OFF, enabled: true, preset: 'pop', genre_presets: true, styles: [{ genre: 'Electronic', preset: 'bass-boost' }] }
    expect(equalizerChoice({ ...eq, enabled: false }, ['Electronic'])).toEqual({ id: 'flat', name: 'Flat', why: 'off' })
    expect(equalizerChoice(eq, ['Electronic', 'House'])).toEqual({ id: 'bass-boost', name: 'Bass boost', why: 'style', style: 'Electronic' })
    expect(equalizerChoice(eq, ['Hard Rock'])).toEqual({ id: 'rock', name: 'Rock', why: 'genre' })
    expect(equalizerChoice(eq, ['Other'])).toEqual({ id: 'pop', name: 'Pop', why: 'all' })
  })
})

describe('isFlat', () => {
  it('is true only when every gain and the preamp are zero', () => {
    expect(isFlat(FLAT)).toBe(true)
    expect(isFlat(curveFor(OFF, ['Rock']))).toBe(true)
    expect(isFlat({ ...FLAT, preamp: -1 })).toBe(false)
    expect(isFlat(curveFor({ ...OFF, enabled: true, preset: 'rock' }, []))).toBe(false)
  })
})

describe('a pick in the car', () => {
  const own: Equalizer = { ...OFF, enabled: true, preset: 'pop', genre_presets: true, styles: [{ genre: 'Electronic', preset: 'bass-boost' }] }
  const marked = (eq: Equalizer, genres: string[]) => equalizerPicks(eq, genres).filter((p) => p.current).map((p) => p.id)
  it('marks the one row the song plays with', () => {
    expect(marked({ ...own, enabled: false }, ['Electronic'])).toEqual(['off'])
    expect(marked(own, ['Hard Rock'])).toEqual(['genres'])
    expect(marked(own, ['Electronic'])).toEqual(['bass-boost'])
    expect(marked(own, ['Other'])).toEqual(['pop'])
    expect(marked({ ...own, preset: 'custom' }, ['Other'])).toEqual(['custom'])
    expect(equalizerPicks(own, ['Electronic']).find((p) => p.current)?.subtitle).toBe('From your style “Electronic”')
  })
  it('is what the song then plays with', () => {
    for (const genres of [['Hard Rock'], ['Electronic'], ['Other']]) for (const id of ['off', 'jazz', 'flat']) expect(marked(pickEqualizer(own, id, genres), genres)).toEqual([id])
    expect(marked(pickEqualizer({ ...own, enabled: false, genre_presets: false }, 'genres', ['Hard Rock']), ['Hard Rock'])).toEqual(['genres'])
  })
  it('changes a style only for its own songs', () => {
    expect(pickEqualizer(own, 'jazz', ['Electronic'])).toMatchObject({ preset: 'pop', genre_presets: true, styles: [{ genre: 'Electronic', preset: 'jazz' }] })
    expect(pickEqualizer(own, 'jazz', ['Other'])).toMatchObject({ preset: 'jazz', genre_presets: false, styles: own.styles })
  })
})

describe('toggleEqualizer', () => {
  it('keeps what was set up, and is heard when nothing was', () => {
    const set: Equalizer = { ...OFF, preset: 'pop' }
    expect(toggleEqualizer(set)).toEqual({ ...set, enabled: true })
    expect(toggleEqualizer(toggleEqualizer(set))).toEqual(set)
    expect(isFlat(curveFor(toggleEqualizer(OFF), ['Rock']))).toBe(false)
  })
})
