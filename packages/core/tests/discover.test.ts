import { createApiClient } from '@lithium/api-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAlbums as lbAlbums, parseArtists, parseFresh, parseSimilar } from '../src/discover/listenbrainz'
import type { Found } from '../src/discover/cache'
import { betterPresence, presenceQuery, requestKey, tileStatus } from '../src/discover/presence'
import { parseMinRating, seedsOf, tmdbSpecs, watchedOn } from '../src/discover/rows'

const noSeeds = { movies: [], shows: [], artist: null }
const today = new Date('2026-11-30T12:00:00')

/** Answers fetches by URL substring; anything else is a 404. */
function serve(routes: Record<string, unknown>) {
  const asked: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      asked.push(url)
      const hit = Object.entries(routes).find(([part]) => url.includes(part))
      if (!hit) return new Response('', { status: 404 })
      if (hit[1] === 'fail') return new Response('', { status: 503 })
      return new Response(JSON.stringify(hit[1]), { status: 200 })
    }),
  )
  return asked
}

/** The TMDB key the apps give the providers ('' for none). */
let key = 'key'

/** A fresh module (and so a fresh cache) per test, with the key. */
async function fresh<T>(load: () => Promise<T>): Promise<T> {
  vi.resetModules()
  ;(await import('../src/discover/tmdb')).configureProviders({ tmdbKey: () => key || undefined })
  return load()
}
const rows = () => fresh(() => import('../src/discover/rows'))
const search = () => fresh(() => import('../src/discover/search'))

const movie = (id: number, title: string) => ({ id, title, release_date: '1999-03-31', poster_path: `/${id}.jpg`, vote_average: 8.1, vote_count: 10 })

beforeEach(() => {
  key = 'key'
})
afterEach(() => vi.unstubAllGlobals())

describe('row lists', () => {
  it('uses the fixed lists for grown-ups', () => {
    expect(tmdbSpecs('movie', undefined, null, today, 'FR').map((s) => [s.title, s.path])).toEqual([
      ['Trending this week', '/trending/movie/week'],
      ['Popular', '/movie/popular'],
      ['Best rated', '/movie/top_rated'],
      ['In cinemas now', '/movie/now_playing'],
      ['Coming soon', '/movie/upcoming'],
    ])
    const shows = tmdbSpecs('tv', undefined, null, today, 'US')
    expect(shows.at(-1)).toMatchObject({ title: 'New shows', query: { 'first_air_date.gte': '2026-10-01', 'first_air_date.lte': '2026-11-30' } })
  })

  it('filters every row by genre and by a kid’s certification', () => {
    const kids = tmdbSpecs('movie', 35, 10, today, 'US')
    expect(kids.map((s) => s.title)).toEqual(['Popular', 'Best rated', 'New releases', 'Coming soon'])
    for (const spec of kids) {
      expect(spec.path).toBe('/discover/movie')
      expect(spec.query).toMatchObject({ with_genres: '35', certification_country: 'US', 'certification.lte': 'PG', include_adult: 'false' })
    }
    expect(tmdbSpecs('tv', undefined, 15, today, 'US')[0]!.query['certification.lte']).toBe('TV-14')
  })

  it('asks TMDB for titles rated at least the minimum, with enough votes', () => {
    const rated = tmdbSpecs('movie', undefined, null, today, 'US', 7)
    expect(rated.map((s) => s.title)).toEqual(['Popular', 'Best rated', 'New releases', 'Coming soon'])
    expect(rated[0]!.query).toMatchObject({ 'vote_average.gte': '7', 'vote_count.gte': '100' })
    // Best rated keeps its own, higher, vote count.
    expect(rated[1]!.query['vote_count.gte']).toBe('300')
  })

  it('reads a saved minimum rating only when Discover offers it', () => {
    expect(parseMinRating('7')).toBe(7)
    expect([parseMinRating('5'), parseMinRating(null), parseMinRating('x')]).toEqual([undefined, undefined, undefined])
  })
})

describe('Discover rows', () => {
  it('without a key, has no movie rows and takes shows from TVmaze', async () => {
    key = ''
    const show = (id: number, name: string) => ({ id, name, weight: 90 - id, network: { name: 'AMC' }, image: { original: `https://img/${id}.jpg` } })
    serve({
      'tvmaze.com/schedule/web': [],
      'tvmaze.com/schedule?': [
        { season: 1, number: 1, show: show(1, 'Pilot show') },
        { season: 2, number: 5, show: show(2, 'Later show') },
      ],
    })
    const { discoverRows } = await rows()
    expect(await discoverRows('movie', { maxAge: null, seeds: noSeeds, today })).toEqual({ rows: [], needsKey: true })
    const shows = await discoverRows('show', { maxAge: null, seeds: noSeeds, today })
    expect(shows.needsKey).toBe(true)
    expect(shows.rows.map((r) => [r.title, r.items.map((t) => t.ref)])).toEqual([
      ['Airing now', ['tvmaze-2']],
      ['Season premieres', ['tvmaze-1']],
    ])
    expect(shows.rows[1]!.items[0]!.subtitle).toBe('AMC')
    // TVmaze has no ratings: nothing for kids.
    expect((await discoverRows('show', { maxAge: 10, seeds: noSeeds, today })).rows).toEqual([])
  })

  it('keeps only TVmaze shows rated at least the minimum', async () => {
    key = ''
    const show = (id: number, average: number | null) => ({ id, name: `Show ${id}`, weight: 90 - id, rating: { average }, network: { name: 'AMC' } })
    serve({
      'tvmaze.com/schedule/web': [],
      'tvmaze.com/schedule?': [1, 2, 3].map((id) => ({ season: 2, number: 5, show: show(id, [8.1, 6.4, null][id - 1]!) })),
    })
    const { discoverRows } = await rows()
    // Another day than the test above: TVmaze's answers are kept in memory by address.
    const shows = await discoverRows('show', { maxAge: null, seeds: noSeeds, today: new Date('2026-12-02T12:00:00Z'), minRating: 7 })
    expect(shows.rows.map((r) => [r.title, r.items.map((t) => t.ref)])).toEqual([['Airing now', ['tvmaze-1']]])
  })

  it('lists movies in order, with recommendations from the person’s titles', async () => {
    serve({
      '/trending/movie/week': { results: [movie(603, 'The Matrix')] },
      '/movie/popular': { results: [movie(604, 'The Matrix Reloaded')] },
      '/movie/top_rated': { results: [movie(603, 'The Matrix')] },
      '/movie/now_playing': { results: [] },
      '/movie/upcoming': 'fail',
      '/movie/603/recommendations': { results: [movie(605, 'The Matrix Revolutions')] },
    })
    const { discoverRows } = await rows()
    const found = await discoverRows('movie', { maxAge: null, seeds: { ...noSeeds, movies: [{ tmdb: '603', title: 'The Matrix' }] }, today })
    // Empty and failing rows are left out; "Because you watched…" comes last.
    expect(found.rows.map((r) => r.title)).toEqual(['Trending this week', 'Popular', 'Best rated', 'Because you watched The Matrix'])
    expect(found.rows[3]).toMatchObject({ forYou: true, items: [{ kind: 'movie', ref: 'tmdb-605', providerId: '605', subtitle: '1999' }] })
  })

  it('gives kids only titles certified for their age, and shows by their TheTVDB id', async () => {
    const asked = serve({
      '/discover/movie': { results: [movie(701, 'Up'), movie(702, 'Heat'), movie(703, 'Unrated')] },
      '/movie/701/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG' }] }] },
      '/movie/702/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG-13' }] }] },
      '/movie/703/release_dates': { results: [] },
      '/discover/tv': { results: [{ id: 1396, name: 'Bluey', first_air_date: '2018-10-01' }, { id: 9, name: 'No TVDB' }] },
      '/tv/1396/content_ratings': { results: [{ iso_3166_1: 'US', rating: 'TV-Y' }] },
      '/tv/9/content_ratings': { results: [{ iso_3166_1: 'US', rating: 'TV-Y' }] },
      '/tv/1396/external_ids': { tvdb_id: 353 },
      '/tv/9/external_ids': { tvdb_id: null },
    })
    const { discoverRows } = await rows()
    const movies = await discoverRows('movie', { maxAge: 10, seeds: noSeeds, today })
    for (const row of movies.rows) expect(row.items.map((t) => t.ref)).toEqual(['tmdb-701'])
    expect(asked.some((u) => u.includes('/trending'))).toBe(false)
    expect(asked.filter((u) => u.includes('/discover/movie')).every((u) => u.includes('certification.lte=PG&'))).toBe(true)
    const shows = await discoverRows('show', { maxAge: 10, seeds: noSeeds, today })
    expect(shows.rows[0]!.items.map((t) => t.ref)).toEqual(['thetvdb-353'])
  })

  it('keeps the other music rows when one provider call fails', async () => {
    serve({
      'sitewide/release-groups': 'fail',
      'sitewide/artists': { payload: { artists: [{ artist_mbid: 'a-1', artist_name: 'Air' }, { artist_mbid: null, artist_name: 'Nobody' }] } },
      'fresh-releases': { payload: { releases: [] } },
    })
    const { discoverRows } = await rows()
    const music = await discoverRows('music', { maxAge: 10, seeds: noSeeds, today })
    expect(music).toEqual({ needsKey: false, rows: [{ id: 'artists', title: 'Top artists', forYou: false, items: [{ kind: 'artist', ref: 'mb-a-1', providerId: 'a-1', title: 'Air', subtitle: null, poster: null, rating: null }] }] })
  })
})

describe('ListenBrainz', () => {
  it('lists each album once with the cover of a release', () => {
    const albums = lbAlbums([
      { artist_name: 'BTS', caa_release_mbid: 'r1', release_group_mbid: 'g1', release_group_name: 'ARIRANG' },
      { artist_name: 'BTS', caa_release_mbid: 'r2', release_group_mbid: 'g1', release_group_name: 'ARIRANG' },
      { artist_name: 'Agust D', caa_release_mbid: null, release_group_mbid: 'g2', release_group_name: 'D-DAY' },
      { artist_name: 'Lost', release_group_mbid: null, release_group_name: 'Lost' },
    ])
    expect(albums.map((a) => [a.ref, a.subtitle, a.poster])).toEqual([
      ['mb-g1', 'BTS', 'https://coverartarchive.org/release/r1/front-250'],
      ['mb-g2', 'Agust D', 'https://coverartarchive.org/release-group/g2/front-250'],
    ])
    expect(parseArtists([{ artist_mbid: 'a', artist_name: 'Air' }])[0]).toMatchObject({ kind: 'artist', ref: 'mb-a' })
  })

  it('keeps fresh albums and EPs, most listened first', () => {
    const fresh = parseFresh([
      { release_group_mbid: 'g1', release_name: 'Quiet', artist_credit_name: 'Air', release_group_primary_type: 'Album', listen_count: 1 },
      { release_group_mbid: 'g2', release_name: 'Single', artist_credit_name: 'Air', release_group_primary_type: 'Single', listen_count: 50 },
      { release_group_mbid: 'g3', release_name: 'Loud', artist_credit_name: 'Air', release_group_primary_type: 'EP', listen_count: 9 },
    ])
    expect(fresh.map((f) => f.title)).toEqual(['Loud', 'Quiet'])
  })

  it('lists similar artists without the artist itself', () => {
    const similar = parseSimilar(
      {
        seed: [{ similar_artist_mbid: 'seed', similar_artist_name: 'Seed', total_listen_count: 999 }],
        b: [{ similar_artist_mbid: 'b', similar_artist_name: 'B', total_listen_count: 5 }],
        c: [{ similar_artist_mbid: 'c', similar_artist_name: 'C', total_listen_count: 50 }],
      },
      'seed',
    )
    expect(similar.map((s) => s.title)).toEqual(['C', 'B'])
  })
})

describe('Discover search', () => {
  it('searches TMDB and keeps a kid’s age', async () => {
    const asked = serve({
      '/search/movie': { results: [movie(603, 'The Matrix'), movie(10, 'Toy Story')], total_pages: 2 },
      '/movie/603/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }] }] },
      '/movie/10/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'G' }] }] },
    })
    const { searchTitles } = await search()
    expect((await searchTitles('movie', 'matrix', null)).items.map((t) => t.ref)).toEqual(['tmdb-603', 'tmdb-10'])
    expect((await searchTitles('movie', 'matrix', 10)).items.map((t) => t.ref)).toEqual(['tmdb-10'])
    expect(asked[0]).toContain('query=matrix')
    // The next page, while TMDB has more.
    const next = await searchTitles('movie', 'matrix', null, 2)
    expect(asked.at(-1)).toContain('page=2')
    expect(next.more).toBe(false)
  })

  it('reads TMDB through the server when the app has no key', async () => {
    key = ''
    const fetched = serve({})
    const asked: [string, Record<string, string>][] = []
    const { searchTitles } = await search()
    const { configureProviders } = await import('../src/discover/tmdb')
    configureProviders({
      serverReady: async () => true,
      hasServer: () => true,
      viaServer: async (path, query) => {
        asked.push([path, query])
        return path === '/search/movie' ? { results: [movie(603, 'The Matrix')], total_pages: 1 } : null
      },
    })
    expect((await searchTitles('movie', 'matrix', null)).items.map((t) => t.ref)).toEqual(['tmdb-603'])
    expect(asked[0]).toEqual(['/search/movie', { language: 'en-US', query: 'matrix', include_adult: 'false', page: '1' }])
    // Nothing goes to TMDB itself.
    expect(fetched).toEqual([])
  })

  it('shows an album soon when MusicBrainz keeps refusing its tracks, and gives up on a silent one', async () => {
    const { albumOrArtist } = await import('../src/discover/musicbrainz')
    vi.useFakeTimers()
    const album = '11111111-2222-4333-8444-555555555555'
    const asked = serve({ '/release-group/': { id: album, title: 'Nightfall' }, '/release?': 'fail', 'itunes.apple.com': { results: [] } })
    const start = Date.now()
    const shown = albumOrArtist(album)
    await vi.runAllTimersAsync()
    expect(await shown).toMatchObject({ title: 'Nightfall', tracks: [] })
    expect(asked.filter((url) => url.includes('/release?'))).toHaveLength(2)
    expect(Date.now() - start).toBeLessThan(10_000)

    vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))))
    const silent = expect(albumOrArtist('99999999-2222-4333-8444-555555555555')).rejects.toThrow('aborted')
    await vi.runAllTimersAsync()
    await silent
    vi.useRealTimers()
  })

  it('takes shows from TVmaze without a key, and albums and artists from MusicBrainz', async () => {
    key = ''
    serve({
      'tvmaze.com/search/shows': [{ show: { id: 169, name: 'Breaking Bad', premiered: '2008-01-20' } }],
      '/release-group?query': { count: 1, 'release-groups': [{ id: 'g1', title: 'OK Computer', 'first-release-date': '1997', 'artist-credit': [{ name: 'Radiohead' }] }] },
      '/artist?query': { artists: [{ id: 'a1', name: 'Radiohead' }] },
    })
    const { searchTitles } = await search()
    expect((await searchTitles('show', 'breaking', null)).items.map((t) => [t.ref, t.subtitle])).toEqual([['tvmaze-169', '2008']])
    expect(await searchTitles('show', 'breaking', 10)).toEqual({ items: [], more: false })
    expect(await searchTitles('show', 'breaking', null, 2)).toEqual({ items: [], more: false })
    vi.useFakeTimers()
    const music = searchTitles('music', 'ok computer', null)
    await vi.runAllTimersAsync()
    expect((await music).items.map((t) => [t.kind, t.title, t.subtitle])).toEqual([
      ['artist', 'Radiohead', null],
      ['album', 'OK Computer', 'Radiohead'],
    ])
    expect((await music).more).toBe(false)
    vi.useRealTimers()
  })

  it('pages MusicBrainz albums, with artists on the first page only', async () => {
    const asked = serve({
      '/release-group?query': { count: 45, 'release-groups': [{ id: 'g2', title: 'Kid A', 'first-release-date': '2000' }] },
      '/artist?query': { artists: [{ id: 'a1', name: 'Radiohead' }] },
    })
    const { searchTitles } = await search()
    vi.useFakeTimers()
    const second = searchTitles('music', 'radiohead', null, 2)
    await vi.runAllTimersAsync()
    expect(await second).toMatchObject({ items: [{ kind: 'album', title: 'Kid A' }], more: true })
    expect(asked.some((url) => url.includes('offset=20'))).toBe(true)
    expect(asked.some((url) => url.includes('/artist?'))).toBe(false)
    vi.useRealTimers()
  })
})

describe('A title not in a library', () => {
  const detail = () => fresh(() => import('../src/discover/detail'))

  it('opens a show TVmaze doesn’t list yet from TMDB, with its seasons, and offers no request', async () => {
    // TVmaze answers 404 for both its ids (a new show); TMDB has it.
    serve({
      '/find/484572': { tv_results: [{ id: 338549 }] },
      '/tv/338549/season/1': { episodes: [{ season_number: 1, episode_number: 1, name: 'Épisode 1', air_date: '2026-11-20' }] },
      '/tv/338549?': {
        name: 'Mascarade',
        first_air_date: '2026-11-20',
        overview: 'Un jeu.',
        poster_path: '/p.jpg',
        genres: [{ name: 'Comédie' }],
        vote_average: 6,
        vote_count: 5,
        seasons: [
          { season_number: 0, air_date: null },
          { season_number: 1, air_date: '2026-11-20' },
        ],
        external_ids: { imdb_id: 'tt43620104' },
      },
    })
    const found = await (await detail()).titleDetail('thetvdb-484572', null)
    expect(found).toMatchObject({ kind: 'show', title: 'Mascarade', year: 2026, imdb: 'tt43620104', request: null })
    expect(found && typeof found === 'object' && found.seasons).toEqual([{ number: 1, premiere: '2026-11-20', episodes: [{ season: 1, number: 1, title: 'Épisode 1', airdate: '2026-11-20' }] }])
  })

  it('is not there when neither TVmaze nor TMDB knows the show', async () => {
    serve({})
    expect(await (await detail()).titleDetail('thetvdb-1', null)).toBeNull()
  })
})

describe('Row pages', () => {
  it('loads a TMDB row’s next page and says when there are more', async () => {
    const asked = serve({ '/trending/movie/week': { results: [movie(604, 'The Matrix Reloaded')], total_pages: 3 } })
    const { rowPage } = await rows()
    const page = await rowPage('movie', 'trending', 2, { maxAge: null, seeds: noSeeds, today })
    expect(page).toMatchObject({ title: 'Trending this week', more: true, items: [{ ref: 'tmdb-604' }] })
    expect(asked[0]).toContain('page=2')
    expect((await rowPage('movie', 'trending', 3, { maxAge: null, seeds: noSeeds, today }))?.more).toBe(false)
    expect(await rowPage('movie', 'nope', 1, { maxAge: null, seeds: noSeeds, today })).toBeNull()
  })
})

describe('betterPresence', () => {
  it('keeps the best way a title is had across servers: own copy, then stream, then checking', () => {
    expect(betterPresence(undefined, 'none')).toBeUndefined()
    expect(betterPresence(undefined, 'checking')).toBe('checking')
    expect(betterPresence('checking', 'stream')).toBe('stream')
    expect(betterPresence('here', 'stream')).toBe('here')
    expect(betterPresence('stream', 'none')).toBe('stream')
  })
})

describe('tile status', () => {
  const found = (ref: string, kind: Found['kind'] = 'movie', ids?: { thetvdb?: string }): Found => ({ kind, ref, providerId: ref.split('-').at(-1)!, title: 'T', subtitle: null, poster: null, rating: null, ids })
  it('asks servers by kind and provider ids, and not for library references', () => {
    expect(presenceQuery(found('tmdb-603'))).toEqual({ kind: 'movie', tmdb: '603' })
    expect(presenceQuery(found('tvmaze-1', 'show', { thetvdb: '81189' }))).toEqual({ kind: 'show', tvmaze: '1', thetvdb: '81189' })
    expect(presenceQuery(found('s-abc-12'))).toBeNull()
  })
  it('keys requests by the id they use: not TMDB shows (TVmaze)', () => {
    expect(requestKey(found('tmdb-603'))).toBe('movie 603')
    expect(requestKey(found('thetvdb-81189', 'show'))).toBeNull()
    expect(requestKey(found('mbartist-a1', 'artist'))).toBe('artist a1')
  })
  it('says here for an own copy (watched or not), stream for a streaming copy', () => {
    expect(tileStatus('watched', undefined)).toEqual({ here: true, watched: true, request: undefined, stream: undefined })
    expect(tileStatus('checking', 'pending')).toEqual({ here: false, watched: false, request: 'pending', stream: 'checking' })
    expect(tileStatus(undefined, undefined)).toEqual({ here: false, watched: false, request: undefined, stream: undefined })
  })
})

describe('seeds', () => {
  const item = (id: number, kind: string, title: string, last: string, external_ids: Record<string, string>) => ({ id, kind, title, last_played_at: last, external_ids }) as never
  it('takes movies and shows the person watched, most recent first, each once', () => {
    const seeds = seedsOf([
      item(1, 'movie', 'Old', '2026-01-01', { tmdb: '1' }),
      item(2, 'movie', 'New', '2026-03-01', { tmdb: '2' }),
      item(3, 'movie', 'New again', '2026-02-01', { tmdb: '2' }),
      item(4, 'show', 'Lost', '2026-02-15', { thetvdb: '73739' }),
      item(5, 'movie', 'No id', '2026-04-01', {}),
    ])
    expect(seeds).toEqual({ movies: [{ tmdb: '2', title: 'New' }, { tmdb: '1', title: 'Old' }], shows: [{ tvdb: '73739', imdb: null, title: 'Lost' }], artist: null })
  })
  it('reads the latest plays of the movie and show libraries, never titles not played', async () => {
    serve({
      '/libraries/1/items?sort=played': { items: [item(1, 'movie', 'Finished', '2026-03-01', { tmdb: '1' }), item(2, 'movie', 'Never', null as never, { tmdb: '2' })], total: 2 },
      '/libraries/2/items?sort=played': { items: [item(9, 'show', 'Lost', '2026-05-01', { thetvdb: '73739' })], total: 1 },
      '/libraries': [{ id: 1, kind: 'movies' }, { id: 2, kind: 'shows' }, { id: 3, kind: 'music' }],
    })
    vi.stubGlobal('fetch', ((f) => (r: Request) => f(r.url))(fetch as unknown as (url: string) => Promise<Response>))
    expect((await watchedOn(createApiClient('http://lithium.test'))).map((i) => i.title)).toEqual(['Finished', 'Lost'])
  })
})
