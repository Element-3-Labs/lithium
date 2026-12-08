import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, parseRatingSource, parseView, viewParams, viewQuery } from '../src/librarySort'

describe('library view', () => {
  it('reads the address first, then the saved view, then the default', () => {
    expect(parseView(new URLSearchParams(''), null)).toEqual(DEFAULT_VIEW)
    expect(parseView(new URLSearchParams('sort=rating&genre=Drama&unwatched=1'), { sort: 'year' })).toEqual({ sort: 'rating', order: 'desc', unwatched: true, fresh: false, genre: 'Drama' })
    expect(parseView(new URLSearchParams(''), { sort: 'year', order: 'asc', unwatched: true })).toEqual({ sort: 'year', order: 'asc', unwatched: true, fresh: false, genre: '' })
    expect(parseView(new URLSearchParams('sort=rotten_tomatoes&fresh=1'), null)).toEqual({ ...DEFAULT_VIEW, sort: 'rotten_tomatoes', order: 'desc', fresh: true })
  })
  it('ignores values it does not know', () => {
    expect(parseView(new URLSearchParams('sort=size&order=up'), null)).toEqual(DEFAULT_VIEW)
    expect(parseView(new URLSearchParams(''), { sort: 'x' as never, genre: 3 as never })).toEqual(DEFAULT_VIEW)
  })
  it('writes only what differs from the defaults', () => {
    expect(viewParams(DEFAULT_VIEW)).toEqual({})
    expect(viewParams({ sort: 'year', order: 'desc', unwatched: false, fresh: false, genre: '' })).toEqual({ sort: 'year' })
    expect(viewParams({ sort: 'year', order: 'asc', unwatched: true, fresh: true, genre: 'Crime' })).toEqual({ sort: 'year', order: 'asc', unwatched: '1', fresh: '1', genre: 'Crime' })
    expect(viewQuery(DEFAULT_VIEW)).toEqual({ sort: 'title', order: 'asc', unwatched: undefined, fresh: undefined, genre: undefined, rating_source: undefined })
  })
  it('sends the rating source only with the rating sort, and not for the best score', () => {
    const rating = { ...DEFAULT_VIEW, sort: 'rating' as const, order: 'desc' as const }
    expect(viewQuery(rating, 'imdb').rating_source).toBe('imdb')
    expect(viewQuery(rating, 'best').rating_source).toBeUndefined()
    expect(viewQuery(DEFAULT_VIEW, 'imdb').rating_source).toBeUndefined()
  })
})

describe('rating source', () => {
  it('reads a known source, else the best score', () => {
    expect(parseRatingSource('metacritic')).toBe('metacritic')
    expect(parseRatingSource('letterboxd')).toBe('best')
    expect(parseRatingSource(null)).toBe('best')
  })
})
