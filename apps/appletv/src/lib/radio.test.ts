import { describe, expect, it } from 'vitest'
import { libraryCount, stationCaption, stationLine } from './radio'

describe('stationLine', () => {
  it('joins the country and the first two genres', () => {
    expect(stationLine({ kind: 'station', country: 'France', genres: ['jazz', 'soul', 'funk'] })).toBe('France · jazz · soul')
  })
  it('skips what’s missing, a restored station’s genres included', () => {
    expect(stationLine({ kind: 'station', country: null, genres: ['news'] })).toBe('news')
    expect(stationLine({ kind: 'station', country: 'Peru' } as never)).toBe('Peru')
    expect(stationLine({ kind: 'station', genres: [] })).toBe('')
  })
})

describe('stationCaption', () => {
  it('says "Radio" for a radio of music, the country for a station', () => {
    expect(stationCaption({ kind: 'mix', country: 'France', genres: ['jazz'] })).toBe('Radio · jazz')
    expect(stationCaption({ kind: 'station', country: 'France', genres: ['jazz'] })).toBe('France · jazz')
  })
})

describe('libraryCount', () => {
  const base = { radio: true, narrowed: false, total: 3, stations: 2, mixes: 1 }
  it('counts a radio library’s stations and radios', () => {
    expect(libraryCount(base)).toBe('2 stations · 1 radio')
    expect(libraryCount({ ...base, stations: 0, mixes: 2 })).toBe('2 radios')
    expect(libraryCount({ ...base, stations: 1, mixes: 3 })).toBe('1 station · 3 radios')
  })
  it('counts stations alone without radios', () => {
    expect(libraryCount({ ...base, mixes: 0, total: 1 })).toBe('1 station')
    expect(libraryCount({ ...base, mixes: 0, total: 1200 })).toBe('1,200 stations')
  })
  it('says what was found when searched or filtered, and items elsewhere', () => {
    expect(libraryCount({ ...base, narrowed: true })).toBe('3 found')
    expect(libraryCount({ ...base, radio: false, total: 1204 })).toBe('1,204 items')
  })
})
