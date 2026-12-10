import { describe, expect, it } from 'vitest'
import { chosenParts, filtersToSend, genreChips, genresByCount, toggleGenre, toggleLibrary } from './newTitles'

describe('genres', () => {
  it('adds counts across libraries, most first', () => {
    expect(genresByCount([[{ label: 'Drama', count: 2 }, { label: 'Comedy', count: 5 }], [{ label: 'Drama', count: 4 }]])).toEqual(['Drama', 'Comedy'])
  })
  it('keeps skipped genres among the chips, once', () => {
    expect(genreChips(['Horror', 'Drama'], ['Drama', 'Comedy'])).toEqual(['Horror', 'Drama', 'Comedy'])
  })
  it('toggles a genre whatever its case', () => {
    expect(toggleGenre(['drama'], 'Drama')).toEqual([])
    expect(toggleGenre([], 'Drama')).toEqual(['Drama'])
  })
})

describe('toggleLibrary', () => {
  it('adds and removes, but keeps the last one', () => {
    expect(toggleLibrary([1], 2, true)).toEqual([1, 2])
    expect(toggleLibrary([1, 2], 1, false)).toEqual([2])
    expect(toggleLibrary([2], 2, false)).toEqual([2])
  })
})

describe('filters', () => {
  it('counts what differs from everything new; an old server sends none', () => {
    expect(chosenParts(undefined)).toBe(0)
    expect(chosenParts({ libraries: [], skip_genres: ['Drama'], announce: null })).toBe(1)
  })
  it('sends no library choice as every library', () => {
    expect(filtersToSend({ libraries: [] })).toEqual({ libraries: null })
    expect(filtersToSend({ libraries: [3] })).toEqual({ libraries: [3] })
  })
})
