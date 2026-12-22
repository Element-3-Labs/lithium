import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSongs, pickAlbum, plain } from '../src/discover/itunes'
import { parseAlbum, parseAlbums as mbAlbums, parseTracks } from '../src/discover/musicbrainz'
import { ageOf, minAge, parseList, parseMovie, trailerOf, usCertification } from '../src/discover/tmdb'
import { nextAiring, parseSchedule, parseSeasons, parseShow } from '../src/discover/tvmaze'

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

const movie = (id: number, title: string) => ({ id, title, release_date: '1999-03-31', poster_path: `/${id}.jpg`, vote_average: 8.1, vote_count: 10 })

afterEach(() => vi.unstubAllGlobals())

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
    const { albumOrArtist } = await import('../src/discover/musicbrainz')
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
    const { albumOrArtist } = await import('../src/discover/musicbrainz')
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
    const { albumOrArtist } = await import('../src/discover/musicbrainz')
    expect(await albumOrArtist('null')).toBeNull()
    expect(asked).toEqual([])
  })
})

describe('MusicBrainz through the server', () => {
  it('asks the signed-in server, and MusicBrainz itself only when the server can’t', async () => {
    vi.resetModules()
    const { configureProviders } = await import('../src/discover/tmdb')
    const { searchMusic } = await import('../src/discover/musicbrainz')
    const asked: [string, Record<string, string>][] = []
    configureProviders({
      musicbrainz: async (path, query) => {
        asked.push([path, query])
        if (path === '/release-group') throw new Error('MusicBrainz answered 503')
        return { artists: [{ id: 'a1', name: 'A Perfect Circle' }] }
      },
    })
    const direct = serve({})
    // The albums didn't answer; the artist did, and comes first.
    const { items } = await searchMusic('A Perfect Circle')
    expect(items.map((i) => [i.kind, i.title])).toEqual([['artist', 'A Perfect Circle']])
    expect(asked).toContainEqual(['/artist', { query: 'A Perfect Circle', limit: '8' }])
    expect(direct).toEqual([])

    // A server too old to offer it: MusicBrainz is asked directly.
    configureProviders({ musicbrainz: async () => undefined })
    const fromMusicBrainz = serve({ 'musicbrainz.org/ws/2/artist': { artists: [] }, 'musicbrainz.org/ws/2/release-group': { 'release-groups': [] } })
    await searchMusic('Tool')
    expect(fromMusicBrainz.some((u) => u.includes('musicbrainz.org/ws/2/artist?query=Tool&limit=8&fmt=json'))).toBe(true)
  })

  it('fails only when neither albums nor artists answered', async () => {
    vi.resetModules()
    const { configureProviders } = await import('../src/discover/tmdb')
    const { searchMusic } = await import('../src/discover/musicbrainz')
    configureProviders({ musicbrainz: () => Promise.reject(new Error('MusicBrainz answered 503')) })
    await expect(searchMusic('Nobody')).rejects.toThrow('503')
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
