import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Found } from '../src/discover/cache'
import { mainPlatforms } from '../src/discover/watch'
import { filterParams, foundInYears, inYears, offeredKinds, parseFilters, providerKinds, searchQueries, tmdbOf, yearRange } from '../src/searchFilters'

const found = (over: Partial<Found>): Found => ({ kind: 'movie', ref: 'tmdb-1', providerId: '1', title: 'T', subtitle: null, poster: null, rating: null, ...over })

describe('search filters', () => {
  it('reads and writes the address, unknown values falling back to All and Any', () => {
    const filters = parseFilters(new URLSearchParams('q=heat&kind=movie&year=1990s&platform=8'))
    expect(filters).toEqual({ kind: 'movie', year: '1990s', platform: 8 })
    expect(filterParams('heat', filters)).toEqual({ q: 'heat', kind: 'movie', year: '1990s', platform: '8' })
    expect(parseFilters(new URLSearchParams('kind=songs&year=1991&platform=-2'))).toEqual({ kind: 'all', year: null, platform: null })
    expect(filterParams('heat', { kind: 'all', year: null, platform: null })).toEqual({ q: 'heat' })
    // A platform is for movies and shows: music drops it.
    expect(parseFilters(new URLSearchParams('kind=music&platform=8')).platform).toBeNull()
  })

  it('offers the kinds the libraries have, and only movies and shows with a platform', () => {
    expect(offeredKinds(['movies', 'music'], null)).toEqual(['all', 'movie', 'music'])
    expect(offeredKinds(['movies', 'shows', 'music', 'other', 'radio'], 8)).toEqual(['all', 'movie', 'show'])
  })

  it('turns a decade into bounds and keeps titles within it', () => {
    expect(yearRange('1990s')).toEqual({ year_from: 1990, year_to: 1999 })
    expect(yearRange('older')).toEqual({ year_to: 1949 })
    expect(yearRange(null)).toEqual({})
    expect([inYears(1995, '1990s'), inYears(2000, '1990s'), inYears(null, '1990s'), inYears(null, null), inYears(1930, 'older')]).toEqual([true, false, false, true, true])
    expect(foundInYears([found({ year: 1995 }), found({ year: 2004 }), found({})], '1990s').map((f) => f.year)).toEqual([1995])
  })

  it('asks the server for each section of a kind', () => {
    expect(searchQueries('all').map((s) => [s.key, s.kind])).toEqual([['titles', undefined], ['album', 'album'], ['track', 'track']])
    expect(searchQueries('music').map((s) => s.kind)).toEqual(['artist', 'album', 'track'])
    expect(searchQueries('movie')).toEqual([{ key: 'movie', title: 'In your libraries', kind: 'movie' }])
    expect([providerKinds('all'), providerKinds('music'), providerKinds('radio')]).toEqual([['movie', 'show'], ['music'], []])
  })

  it('finds a title\'s TMDB id: a library item by its ids, a provider title by its ref or ids', () => {
    expect(tmdbOf({ item: { kind: 'show', external_ids: { tmdb: '1396' } } })).toEqual({ kind: 'tv', id: '1396' })
    expect(tmdbOf({ item: { kind: 'artist', external_ids: { tmdb: '1' } } })).toBeNull()
    expect(tmdbOf({ found: found({ ref: 'tmdb-603' }) })).toEqual({ kind: 'movie', id: '603' })
    expect(tmdbOf({ found: found({ kind: 'show', ref: 'thetvdb-81189', ids: { tmdb: '1396' } }) })).toEqual({ kind: 'tv', id: '1396' })
    expect(tmdbOf({ found: found({ kind: 'show', ref: 'tvmaze-169' }) })).toBeNull()
  })
})

describe('platforms', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the region\'s first services, each once', () => {
    const p = (id: number, name: string, ch: number, priority = 99) => ({ provider_id: id, provider_name: name, logo_path: `/${id}.png`, display_priority: priority, display_priorities: { CH: ch } })
    const platforms = mainPlatforms([p(9, 'Prime Video', 2), p(8, 'Netflix', 1), p(8, 'Netflix', 1), p(337, 'Disney Plus', 3), p(2, 'Apple TV Store', 0), p(10, 'Amazon Video', 0), p(3, 'JustWatch TV Free', 0), { provider_id: 1, provider_name: 'Elsewhere', display_priority: 0 }], 'CH')
    expect(platforms.map((x) => x.name)).toEqual(['Elsewhere', 'Netflix', 'Prime Video', 'Disney Plus'])
    expect(platforms[1]!.logo).toBe('https://image.tmdb.org/t/p/w92/8.png')
  })

  it('keeps the titles that stream on a service, asking TMDB once per title', async () => {
    const asked: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        asked.push(url)
        const flatrate = url.includes('/movie/603/') ? [{ provider_id: 8 }] : [{ provider_id: 9 }]
        return new Response(JSON.stringify({ results: { CH: { flatrate } } }), { status: 200 })
      }),
    )
    vi.resetModules()
    const tmdb = await import('../src/discover/tmdb')
    tmdb.configureProviders({ tmdbKey: () => 'key', language: () => 'fr-CH' })
    const { onPlatform } = await import('../src/discover/watch')
    const titles = [{ id: '603' }, { id: '604' }, { id: '' }]
    const kept = await onPlatform(titles, 8, (t) => (t.id ? { kind: 'movie', id: t.id } : null))
    expect(kept).toEqual([{ id: '603' }])
    await onPlatform(titles, 8, (t) => (t.id ? { kind: 'movie', id: t.id } : null))
    expect(asked.length).toBe(2)
  })
})
