import { describe, expect, it } from 'vitest'
import { filterReleases, parseMovieReleases, parseScheduleDay, PER_DAY, type Release } from '../src/lib/calendar'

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
