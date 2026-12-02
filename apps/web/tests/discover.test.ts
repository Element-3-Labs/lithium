import { betterPresence } from '../src/lib/discover/servers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAlbums as lbAlbums, parseArtists, parseFresh, parseSimilar } from '../src/lib/discover/listenbrainz'
import { parseSongs, pickAlbum, plain } from '../src/lib/discover/itunes'
import { parseAlbum, parseAlbums as mbAlbums, parseTracks } from '../src/lib/discover/musicbrainz'
import { tmdbSpecs } from '../src/lib/discover/rows'
import { ageOf, minAge, parseList, parseMovie, trailerOf, usCertification } from '../src/lib/discover/tmdb'
import { nextAiring, parseSchedule, parseSeasons, parseShow } from '../src/lib/discover/tvmaze'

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

/** A fresh module (and so a fresh cache) per test. */
async function rows() {
  vi.resetModules()
  return import('../src/lib/discover/rows')
}

const movie = (id: number, title: string) => ({ id, title, release_date: '1999-03-31', poster_path: `/${id}.jpg`, vote_average: 8.1, vote_count: 10 })

beforeEach(() => vi.stubEnv('VITE_TMDB_KEY', 'key'))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('TMDB', () => {
  it('reads list entries of movies and shows', () => {
    const list = parseList({ results: [movie(603, 'The Matrix'), { id: 1396, name: 'Breaking Bad', first_air_date: '2008-01-20', vote_count: 0, vote_average: 9 }, { id: 1, title: ' ' }] })
    expect(list).toEqual([
      { id: 603, title: 'The Matrix', year: 1999, poster: 'https://image.tmdb.org/t/p/original/603.jpg', backdrop: null, rating: 8.1 },
      { id: 1396, title: 'Breaking Bad', year: 2008, poster: null, backdrop: null, rating: null },
    ])
    expect(parseList(null)).toEqual([])
  })

  it('maps ages to US certifications', () => {
    const cases: ['movie' | 'tv', number, string][] = [
      ['movie', 0, 'G'], ['movie', 8, 'PG'], ['movie', 12, 'PG'], ['movie', 13, 'PG-13'], ['movie', 17, 'R'], ['movie', 18, 'NC-17'],
      ['tv', 6, 'TV-G'], ['tv', 10, 'TV-PG'], ['tv', 14, 'TV-14'], ['tv', 21, 'TV-MA'],
    ]
    for (const [kind, age, cert] of cases) expect(usCertification(kind, age), `${kind} ${age}`).toBe(cert)
  })

  it('reads certifications as ages, region first, unrated as unknown', () => {
    expect(minAge('PG-13')).toBe(13)
    expect(minAge('FSK 12')).toBe(12)
    expect(minAge('MA15+')).toBe(15)
    expect(minAge('NR')).toBeNull()
    expect(minAge('99')).toBeNull()
    const ratings: [string, string][] = [['DE', '16'], ['US', 'R'], ['FR', '12']]
    expect(ageOf(ratings, 'FR')).toBe(12)
    expect(ageOf(ratings, 'GB')).toBe(17)
    expect(ageOf([['US', 'NR']], 'US')).toBeNull()
  })

  it('reads a movie to request by its TMDB id', () => {
    const detail = parseMovie({
      id: 605, title: 'The Matrix Revolutions', release_date: '2003-11-05', overview: 'The end.', genres: [{ name: 'Action' }], runtime: 129,
      vote_average: 6.71, vote_count: 10, credits: { cast: [{ name: 'Keanu Reeves', character: 'Neo', profile_path: '/k.jpg' }] },
      release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }, { certification: '' }] }] },
    })!
    expect(detail.request).toEqual({ kind: 'movie', providerId: '605' })
    expect(detail.scores).toEqual([{ source: 'tmdb', value: 6.7, max: 10, votes: 10 }])
    expect(detail.cast[0]).toEqual({ name: 'Keanu Reeves', character: 'Neo', photo: 'https://image.tmdb.org/t/p/w185/k.jpg' })
    expect(detail.ratings).toEqual([['US', 'R']])
  })
})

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
})

describe('Discover rows', () => {
  it('without a key, has no movie rows and takes shows from TVmaze', async () => {
    vi.stubEnv('VITE_TMDB_KEY', '')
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

describe('TVmaze and MusicBrainz', () => {
  it('reads a day of the schedule, one entry per show, most popular first', () => {
    const show = (id: number, weight: number) => ({ id, name: `S${id}`, weight, webChannel: { name: 'Netflix' } })
    const day = parseSchedule([
      { season: 1, number: 2, show: show(1, 10) },
      { season: 1, number: 1, _embedded: { show: show(2, 80) } },
      { season: 1, number: 1, show: show(1, 10) },
    ])
    expect(day.map((a) => [a.show.ref, a.premiere, a.show.subtitle])).toEqual([
      ['tvmaze-2', true, 'Netflix'],
      ['tvmaze-1', true, 'Netflix'],
    ])
    expect(day[0]!.show.ids).toEqual({})
  })
  it('keeps the TheTVDB and IMDb ids of a scheduled show', () => {
    const [airing] = parseSchedule([{ season: 1, number: 1, show: { id: 3, name: 'S3', externals: { thetvdb: 81189, imdb: 'tt0903747' } } }])
    expect(airing!.show.ids).toEqual({ thetvdb: '81189', imdb: 'tt0903747' })
  })

  it('reads a show to request by its TVmaze id', () => {
    const detail = parseShow({
      id: 169, name: 'Breaking Bad', premiered: '2008-01-20', summary: '<p>Chemistry.</p>', rating: { average: 9.3 },
      externals: { thetvdb: 81189, imdb: 'tt0903747' }, _embedded: { cast: [{ person: { name: 'Bryan Cranston' }, character: { name: 'Walter White' } }] },
    })!
    expect(detail).toMatchObject({ title: 'Breaking Bad', year: 2008, overview: 'Chemistry.', tvdb: '81189', imdb: 'tt0903747', request: { kind: 'show', providerId: '169' } })
    expect(detail.cast[0]).toEqual({ name: 'Bryan Cranston', character: 'Walter White', photo: null })
  })

  it('reads albums and an artist’s discography, newest first', () => {
    const album = parseAlbum({ id: 'g1', title: 'Discovery', 'first-release-date': '2001-03-12', 'artist-credit': [{ name: 'Daft Punk', joinphrase: '' }] })!
    expect(album).toMatchObject({ kind: 'album', year: 2001, artist: 'Daft Punk', request: { kind: 'album', providerId: 'g1' } })
    const albums = mbAlbums([
      { id: 'a', title: 'Homework', 'first-release-date': '1997-01-20' },
      { id: 'b', title: 'Discovery', 'first-release-date': '2001-03-12' },
    ])
    expect(albums.map((a) => [a.title, a.subtitle])).toEqual([
      ['Discovery', '2001'],
      ['Homework', '1997'],
    ])
  })
})

const G1 = '00000000-0000-4000-8000-000000000001'

describe('MusicBrainz pacing', () => {
  it('tries again when MusicBrainz is busy', async () => {
    vi.useFakeTimers()
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => (++calls === 1 ? new Response('', { status: 503 }) : new Response(JSON.stringify({ id: 'g1', title: 'Discovery' }), { status: 200 }))),
    )
    vi.resetModules()
    const { albumOrArtist } = await import('../src/lib/discover/musicbrainz')
    const found = albumOrArtist(G1)
    await vi.runAllTimersAsync()
    expect((await found)?.title).toBe('Discovery')
    // The album twice (busy, then found); iTunes twice (no such album); its releases for the tracks.
    expect(calls).toBe(5)
    vi.useRealTimers()
  })

  it('waits longer each time MusicBrainz stays busy, then says it is out of reach', async () => {
    vi.useFakeTimers()
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => (++calls <= 4 ? new Response('', { status: 503 }) : new Response(JSON.stringify({ id: 'g1', title: 'Discovery' }), { status: 200 }))),
    )
    vi.resetModules()
    const { albumOrArtist } = await import('../src/lib/discover/musicbrainz')
    const found = albumOrArtist(G1)
    await vi.advanceTimersByTimeAsync(10_000)
    // 2, then 4 s later; the third try waits 8 s.
    expect(calls).toBe(3)
    await vi.runAllTimersAsync()
    expect((await found)?.title).toBe('Discovery')

    calls = -10
    const busy = albumOrArtist('00000000-0000-4000-8000-000000000002')
    const settled = busy.then(() => 'found', () => 'unreachable')
    await vi.runAllTimersAsync()
    expect(await settled).toBe('unreachable')
    vi.useRealTimers()
  })

  it('knows a malformed id isn’t there without asking', async () => {
    const asked = serve({})
    vi.resetModules()
    const { albumOrArtist } = await import('../src/lib/discover/musicbrainz')
    expect(await albumOrArtist('null')).toBeNull()
    expect(asked).toEqual([])
  })
})

describe('Trailers', () => {
  it('takes an official YouTube trailer first', () => {
    expect(
      trailerOf({
        results: [
          { key: 'teaser', site: 'YouTube', type: 'Teaser', official: true },
          { key: 'vimeo', site: 'Vimeo', type: 'Trailer', official: true },
          { key: 'fan', site: 'YouTube', type: 'Trailer', official: false },
          { key: 'real', site: 'YouTube', type: 'Trailer', official: true },
        ],
      }),
    ).toBe('real')
    expect(trailerOf({ results: [{ key: 'fan', site: 'YouTube', type: 'Trailer' }] })).toBe('fan')
    expect(trailerOf(undefined)).toBeNull()
  })
})

describe('Album tracks and previews', () => {
  const song = (trackNumber: number, trackName: string, discNumber = 1) => ({ wrapperType: 'track', trackNumber, discNumber, trackName, previewUrl: `https://p/${trackName}` })

  it('numbers the earliest release’s tracks across discs', () => {
    const tracks = parseTracks([
      { date: '1997-06-16', media: [{ tracks: [{ title: 'Later' }] }] },
      { date: '1997-05-21', media: [{ tracks: [{ title: 'Airbag', length: 284400 }] }, { tracks: [{ title: 'Bonus' }] }] },
    ])
    expect(tracks).toEqual([
      { n: 1, title: 'Airbag', length: 284, preview: null },
      { n: 2, title: 'Bonus', length: null, preview: null },
    ])
  })

  it('takes an iTunes album’s songs as its tracks, with their previews', () => {
    const tracks = parseSongs([
      { wrapperType: 'collection' },
      { ...song(1, 'Bonus', 2), trackTimeMillis: 61_400 },
      song(2, 'Paranoid Android'),
      { ...song(1, 'Airbag'), previewUrl: undefined },
    ])
    expect(tracks).toEqual([
      { n: 1, title: 'Airbag', length: null, preview: null },
      { n: 2, title: 'Paranoid Android', length: null, preview: 'https://p/Paranoid Android' },
      { n: 3, title: 'Bonus', length: 61, preview: 'https://p/Bonus' },
    ])
  })

  it('picks the iTunes album of the same name by the same artist, else none', () => {
    const albums = [
      { collectionId: 1, collectionName: 'OK Computer OKNOTOK 1997 2017', artistName: 'Radiohead' },
      { collectionId: 2, collectionName: 'OK Computer', artistName: 'Radiohead' },
      { collectionId: 3, collectionName: "Killin' It Girl - Single", artistName: 'j-hope & GloRilla' },
      { collectionId: 4, collectionName: 'Allthruthenight - EP', artistName: 'Allthruthenight' },
      { collectionId: 5, collectionName: 'Kid A', artistName: 'A Tribute Band' },
    ]
    expect(pickAlbum(albums, 'OK Computer', 'Radiohead')?.collectionId).toBe(2)
    expect(pickAlbum(albums, 'Killin’ It Girl', 'j-hope')?.collectionId).toBe(3)
    expect(pickAlbum(albums, 'Allthruthenight', 'Allthruthenight')?.collectionId).toBe(4)
    // Another artist's album, or no album of that name: no previews rather than wrong ones.
    expect(pickAlbum(albums, 'Kid A', 'Radiohead')).toBeNull()
    expect(pickAlbum(albums, 'Amnesiac', 'Radiohead')).toBeNull()
    expect(pickAlbum([], 'Kid A', 'Radiohead')).toBeNull()
  })

  it('compares titles in any script, without accents or edition notes', () => {
    expect(plain('Sigur Rós')).toBe('sigurros')
    expect(plain('LOVE YOURSELF 轉 ‘Tear’')).toBe(plain('Love Yourself 轉 \'Tear\''))
    expect(plain('사랑')).not.toBe('')
    expect(plain('Песня')).toBe('песня')
    expect(plain('Airbag (Remastered)')).toBe('airbag')
    // A title of punctuation alone matches no album.
    expect(pickAlbum([{ collectionId: 1, collectionName: '!!!', artistName: 'X' }], '...', 'X')).toBeNull()
  })
})

describe('Show seasons and next airing', () => {
  const ep = (season: number, number: number | null, airdate: string) => ({ season, number, name: `E${number}`, airdate })
  const show = (extra: object) => ({ id: 1, name: 'Show', status: 'Running', ...extra })

  it('lists seasons with their numbered episodes', () => {
    const seasons = parseSeasons(
      show({ _embedded: { seasons: [{ number: 1, premiereDate: '2020-01-01' }, { number: 2, premiereDate: null }], episodes: [ep(1, 1, '2020-01-01'), ep(1, null, '2020-02-01')] } }),
    )
    expect(seasons).toEqual([
      { number: 1, premiere: '2020-01-01', episodes: [{ season: 1, number: 1, title: 'E1', airdate: '2020-01-01' }] },
      { number: 2, premiere: null, episodes: [] },
    ])
  })

  it('says what airs next', () => {
    const seasons = [
      { number: 3, premiereDate: '2026-11-01' },
      { number: 4, premiereDate: '2027-03-03' },
    ]
    // The next episode, and a later season with a date.
    expect(nextAiring(show({ _embedded: { seasons, nextepisode: ep(3, 4, '2026-12-10') } }), '2026-11-30')).toEqual({
      episode: { season: 3, number: 4, title: 'E4', airdate: '2026-12-10' },
      season: { number: 4, premiere: '2027-03-03' },
    })
    // A season announced without a date; its first episode isn't repeated as a season.
    expect(nextAiring(show({ _embedded: { seasons: [{ number: 3, premiereDate: '2026-11-01' }, { number: 4 }] } }), '2026-11-30')).toEqual({ episode: null, season: { number: 4, premiere: null } })
    expect(nextAiring(show({ _embedded: { seasons: [{ number: 4, premiereDate: '2027-03-03' }], nextepisode: ep(4, 1, '2027-03-03') } }), '2026-11-30')?.season).toBeNull()
    // Ended, or nothing known.
    expect(nextAiring(show({ status: 'Ended', _embedded: { seasons: [{ number: 9 }] } }), '2026-11-30')).toBeNull()
    expect(nextAiring(show({ _embedded: { seasons: [{ number: 1, premiereDate: '2020-01-01' }] } }), '2026-11-30')).toBeNull()
  })
})

describe('Discover search', () => {
  it('searches TMDB and keeps a kid’s age', async () => {
    const asked = serve({
      '/search/movie': { results: [movie(603, 'The Matrix'), movie(10, 'Toy Story')], total_pages: 2 },
      '/movie/603/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }] }] },
      '/movie/10/release_dates': { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'G' }] }] },
    })
    vi.resetModules()
    const { searchTitles } = await import('../src/lib/discover/search')
    expect((await searchTitles('movie', 'matrix', null)).items.map((t) => t.ref)).toEqual(['tmdb-603', 'tmdb-10'])
    expect((await searchTitles('movie', 'matrix', 10)).items.map((t) => t.ref)).toEqual(['tmdb-10'])
    expect(asked[0]).toContain('query=matrix')
    // The next page, while TMDB has more.
    const next = await searchTitles('movie', 'matrix', null, 2)
    expect(asked.at(-1)).toContain('page=2')
    expect(next.more).toBe(false)
  })

  it('takes shows from TVmaze without a key, and albums and artists from MusicBrainz', async () => {
    vi.stubEnv('VITE_TMDB_KEY', '')
    serve({
      'tvmaze.com/search/shows': [{ show: { id: 169, name: 'Breaking Bad', premiered: '2008-01-20' } }],
      '/release-group?query': { count: 1, 'release-groups': [{ id: 'g1', title: 'OK Computer', 'first-release-date': '1997', 'artist-credit': [{ name: 'Radiohead' }] }] },
      '/artist?query': { artists: [{ id: 'a1', name: 'Radiohead' }] },
    })
    vi.resetModules()
    const { searchTitles } = await import('../src/lib/discover/search')
    expect((await searchTitles('show', 'breaking', null)).items.map((t) => [t.ref, t.subtitle])).toEqual([['tvmaze-169', '2008']])
    expect(await searchTitles('show', 'breaking', 10)).toEqual({ items: [], more: false })
    expect(await searchTitles('show', 'breaking', null, 2)).toEqual({ items: [], more: false })
    vi.useFakeTimers()
    const music = searchTitles('music', 'ok computer', null)
    await vi.runAllTimersAsync()
    expect((await music).items.map((t) => [t.kind, t.title, t.subtitle])).toEqual([
      ['album', 'OK Computer', 'Radiohead'],
      ['artist', 'Radiohead', null],
    ])
    expect((await music).more).toBe(false)
    vi.useRealTimers()
  })

  it('pages MusicBrainz albums, with artists on the first page only', async () => {
    const asked = serve({
      '/release-group?query': { count: 45, 'release-groups': [{ id: 'g2', title: 'Kid A', 'first-release-date': '2000' }] },
      '/artist?query': { artists: [{ id: 'a1', name: 'Radiohead' }] },
    })
    vi.resetModules()
    const { searchTitles } = await import('../src/lib/discover/search')
    vi.useFakeTimers()
    const second = searchTitles('music', 'radiohead', null, 2)
    await vi.runAllTimersAsync()
    expect(await second).toMatchObject({ items: [{ kind: 'album', title: 'Kid A' }], more: true })
    expect(asked.some((url) => url.includes('offset=20'))).toBe(true)
    expect(asked.some((url) => url.includes('/artist?'))).toBe(false)
    vi.useRealTimers()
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
