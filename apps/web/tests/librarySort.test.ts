import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, parseView, viewParams, viewQuery } from '../src/lib/librarySort'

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
    expect(viewQuery(DEFAULT_VIEW)).toEqual({ sort: 'title', order: 'asc', unwatched: undefined, fresh: undefined, genre: undefined })
  })
})
