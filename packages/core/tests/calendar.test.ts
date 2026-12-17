import { describe, expect, it, vi } from 'vitest'
import { filterReleases, parseMovieReleases, parseMusicReleases, parseScheduleDay, PER_DAY, libraryArtists, weekday, dayBadge, type Release, releaseIsMine } from '../src/discover/calendar'

const show = (id: number, weight = 0, genres: string[] = []) => ({ id, name: `S${id}`, weight, genres, network: { name: 'HBO' } })

describe('parseScheduleDay', () => {
  it('names the first episode of a show and counts the others', () => {
    const day = parseScheduleDay('2026-12-03', [
      { season: 2, number: 2, name: 'Second', show: show(1, 10, ['Drama']) },
      { season: 2, number: 1, name: 'First', show: show(1, 10, ['Drama']) },
      { season: 1, number: 1, name: 'Pilot', _embedded: { show: show(2, 90) } },
    ])
    expect(day.map((r) => [r.title.ref, r.title.subtitle, r.network, r.genres, r.date])).toEqual([
      ['tvmaze-2', 'S01E01 · Pilot', 'HBO', [], '2026-12-03'],
      ['tvmaze-1', 'S02E01 · First + 1 more', 'HBO', ['Drama'], '2026-12-03'],
    ])
  })
  it('keeps a special without a number, and leaves out an episode without its show', () => {
    const day = parseScheduleDay('2026-12-03', [{ season: 1, number: null, show: show(3) }, { season: 1, number: 1 }])
    expect(day.map((r) => [r.title.ref, r.title.subtitle])).toEqual([['tvmaze-3', null]])
  })
})

describe('parseMovieReleases', () => {
  it('keeps titled movies released in the range, with genre names', () => {
    const page = {
      results: [
        { id: 1, title: 'In', release_date: '2026-12-02', genre_ids: [18, 99], popularity: 5, poster_path: '/p.jpg', vote_count: 0 },
        { id: 2, title: 'Late', release_date: '2026-12-10' },
        { id: 3, title: ' ', release_date: '2026-12-02' },
        { id: 4, title: 'No date' },
      ],
    }
    const out = parseMovieReleases(page, new Map([[18, 'Drama']]), '2026-11-30', '2026-12-06')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ date: '2026-12-02', genres: ['Drama'], popularity: 5, title: { ref: 'tmdb-1', subtitle: 'In cinemas', rating: null } })
    expect(parseMovieReleases(null, new Map(), '2026-11-30', '2026-12-06')).toEqual([])
  })
})

describe('filterReleases', () => {
  const release = (ref: string, date: string, kind: 'movie' | 'show', popularity: number, extra: Partial<Release> = {}): Release => ({
    date,
    title: { kind, ref, providerId: ref, title: ref, subtitle: null, poster: null, rating: null },
    genres: [],
    network: null,
    popularity,
    ...extra,
  })
  const all = [
    release('b', '2026-12-02', 'show', 1, { network: 'HBO' }),
    release('a', '2026-12-01', 'show', 9, { genres: ['Drama'] }),
    release('m', '2026-12-01', 'movie', 1),
    release('c', '2026-12-01', 'show', 50),
  ]
  const none = { here: () => false, mine: false, genre: '', network: '' }
  it('orders by day, movies and shows taking turns, each by popularity', () => {
    expect(filterReleases(all, none).map((r) => r.title.ref)).toEqual(['m', 'c', 'a', 'b'])
    const day = [release('m1', '2026-12-01', 'movie', 9), release('m2', '2026-12-01', 'movie', 5), release('s1', '2026-12-01', 'show', 1)]
    expect(filterReleases(day, none).map((r) => r.title.ref)).toEqual(['m1', 's1', 'm2'])
  })
  it('keeps only titles here when mine is on', () => {
    expect(filterReleases(all, { ...none, mine: true, here: (r) => r.title.ref === 'b' }).map((r) => r.title.ref)).toEqual(['b'])
  })
  it('filters by genre and network', () => {
    expect(filterReleases(all, { ...none, genre: 'Drama' }).map((r) => r.title.ref)).toEqual(['a'])
    expect(filterReleases(all, { ...none, network: 'HBO' }).map((r) => r.title.ref)).toEqual(['b'])
  })
  it('caps a day when showing everything, not when showing mine', () => {
    const many = Array.from({ length: PER_DAY + 5 }, (_, n) => release(`t${n}`, '2026-12-01', 'show', n))
    expect(filterReleases(many, none)).toHaveLength(PER_DAY)
    expect(filterReleases(many, { ...none, mine: true, here: () => true })).toHaveLength(PER_DAY + 5)
  })
})

describe('parseMusicReleases', () => {
  const fresh = (id: string, date: string, type: string | null, extra = {}) => ({ release_group_mbid: id, release_name: `A${id}`, artist_credit_name: 'Sia', release_date: date, release_group_primary_type: type, artist_mbids: ['sia'], ...extra })
  it('keeps albums and EPs of the range once, with their artist, cover and artists', () => {
    const found = parseMusicReleases(
      [
        fresh('1', '2026-12-03', 'Album', { caa_release_mbid: 'rel-1', listen_count: 7 }),
        fresh('1', '2026-12-03', 'Album'),
        fresh('2', '2026-12-04', 'EP'),
        fresh('3', '2026-12-04', 'Single'),
        fresh('4', '2026-12-20', 'Album'),
      ],
      '2026-12-01',
      '2026-12-07',
    )
    expect(found.map((r) => [r.title.ref, r.title.kind, r.title.subtitle, r.date, r.popularity, r.artists])).toEqual([
      ['mb-1', 'album', 'Sia', '2026-12-03', 7, ['sia']],
      ['mb-2', 'album', 'Sia', '2026-12-04', 0, ['sia']],
    ])
    expect(found[0]!.title.poster).toBe('https://coverartarchive.org/release/rel-1/front-250')
    expect(found[1]!.title.poster).toBe('https://coverartarchive.org/release-group/2/front-250')
  })
})

describe('releaseIsMine', () => {
  const album = parseMusicReleases([{ release_group_mbid: '9', release_name: 'New', release_date: '2026-12-03', release_group_primary_type: 'Album', artist_mbids: ['a', 'b'] }], '2026-12-01', '2026-12-07')[0]!
  it('keeps an album by an artist in the libraries, or a title that is here', () => {
    expect(releaseIsMine(album, () => false, new Set(['b']))).toBe(true)
    expect(releaseIsMine(album, () => false, new Set(['c']))).toBe(false)
    expect(releaseIsMine(album, () => true, new Set())).toBe(true)
  })
})

describe('libraryArtists', () => {
  it('pages through the music libraries only, keeping the artists’ MusicBrainz ids', async () => {
    const artist = (n: number, mbid?: string) => ({ kind: 'artist', external_ids: mbid ? { musicbrainz: mbid } : {} }) as never
    const pageOf = vi.fn(async (_library: { id: number }, offset: number) => (offset === 0 ? [...Array.from({ length: 499 }, (_, n) => artist(n)), artist(0, 'a1')] : offset === 500 ? [artist(1, 'a2')] : []))
    const ids = await libraryArtists([{ server: 'x', id: 1, kind: 'music' }, { server: 'x', id: 2, kind: 'movies' }], pageOf)
    expect([...ids]).toEqual(['a1', 'a2'])
    expect(pageOf.mock.calls.map(([l, offset]) => [l.id, offset])).toEqual([[1, 0], [1, 500]])
  })
})

describe('day labels', () => {
  it('reads a day at local midnight', () => {
    expect(weekday('2026-12-07')).toBe(new Date(2026, 11, 7).toLocaleDateString(undefined, { weekday: 'short' }))
  })
  it('marks today and tomorrow by name, later days by weekday, across a month end', () => {
    expect(dayBadge('2026-12-31', '2026-12-31')).toBe('Today')
    expect(dayBadge('2027-01-01', '2026-12-31')).toBe('Tomorrow')
    expect(dayBadge('2027-01-02', '2026-12-31')).toBe(weekday('2027-01-02'))
  })
})
