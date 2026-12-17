import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { continueRows, homeStats, interleave, libraryCount, mergeNext, mergeRecent, mergeRediscover, mergeTop, type ServerHome, watchedBy } from '../src/home'
import { parseSections } from '../src/homeSections'

type Item = Schemas['Item']
const item = (id: number, tmdb?: string, kind: Item['kind'] = 'movie') => ({ id, kind, title: `T${id}`, external_ids: tmdb ? { tmdb } : {} }) as unknown as Item
const empty = { available: [], top: [], listened: [], recent: [], next: [], rediscover: [], playlists: [] }
const home = (server: string, part: Partial<Schemas['Home']>): ServerHome => ({ server, home: { ...empty, ...part } })

describe('home rows across servers', () => {
  it('adds up the same title and keeps one badge per name', () => {
    const rows = mergeTop([
      home('a', { top: [{ item: item(1, '603'), plays: 2, viewers: 1, badges: [{ name: 'Alex', avatar_url: null }] }, { item: item(2), plays: 9, viewers: 1, badges: [] }] }),
      home('b', { top: [{ item: item(7, '603'), plays: 1, viewers: 2, badges: [{ name: 'alex', avatar_url: null }, { name: 'Sam', avatar_url: '/s' }] }] }),
    ])
    expect(rows.map((r) => [r.item.id, r.viewers, r.plays])).toEqual([
      [7, 3, 3],
      [2, 1, 9],
    ])
    expect(rows[0]!.badges.map((b) => `${b.name}@${b.server}`)).toEqual(['Alex@a', 'Sam@b'])
  })

  it('sorts recent additions newest first, one copy per title', () => {
    const rows = mergeRecent([
      home('a', { recent: [{ item: item(1, '1'), added_at: '2026-01-02', new_episodes: 0 }] }),
      home('b', { recent: [{ item: item(5, '1'), added_at: '2026-01-05', new_episodes: 3 }, { item: item(6), added_at: '2026-01-03', new_episodes: 0 }] }),
    ])
    expect(rows.map((r) => [r.server, r.item.id, r.new_episodes])).toEqual([
      ['b', 5, 3],
      ['b', 6, 0],
    ])
  })

  it('lets servers take turns and keeps one entry per show', () => {
    expect(interleave<number | string>([[1, 2, 3], ['a']])).toEqual([1, 'a', 2, 3])
    const next = mergeNext([
      home('a', { next: [{ show: item(1, '9', 'show'), episode: item(10, undefined, 'episode'), season: 1 }] }),
      home('b', { next: [{ show: item(2, '9', 'show'), episode: item(20, undefined, 'episode'), season: 2 }] }),
    ])
    expect(next.map((n) => [n.server, n.episode.id])).toEqual([['a', 10]])
    expect(mergeRediscover([home('a', { rediscover: [item(1), item(2)] }), home('b', { rediscover: [item(3)] })]).map((r) => r.item.id)).toEqual([1, 3, 2])
  })

  it('says who watched', () => {
    expect(watchedBy(['Alex'], 1)).toBe('Watched by Alex')
    expect(watchedBy(['Alex', 'Sam'], 2)).toBe('Watched by Alex and Sam')
    expect(watchedBy(['Alex', 'Sam', 'Kim'], 5)).toBe('Watched by Alex, Sam and 3 others')
    expect(watchedBy(['Alex'], 2)).toBe('Watched by Alex and 1 other')
    expect(watchedBy([], 3)).toBe('Watched by 3 people')
    expect(watchedBy(['Alex'], 1, 'Played')).toBe('Played by Alex')
  })
})

describe('home sections on this device', () => {
  it('starts with every row on and keeps valid saved choices only', () => {
    expect(parseSections(null)).toEqual({ available: true, top: true, listened: true, recent: true, next: true, coming: true, rediscover: true, perRow: 20, comingMine: true, comingKinds: ['movie', 'show'], topKinds: ['movie', 'show'], recentKinds: ['movie', 'show', 'music'] })
    expect(parseSections('{"top":false,"recent":"no","hiddenLibraries":["a:1",3],"perRow":30}')).toEqual({ available: true, top: false, listened: true, recent: true, next: true, coming: true, rediscover: true, perRow: 30, comingMine: true, comingKinds: ['movie', 'show'], topKinds: ['movie', 'show'], recentKinds: ['movie', 'show', 'music'] })
    expect(parseSections('{"perRow":7}').perRow).toBe(20)
    expect(parseSections('not json').top).toBe(true)
    expect(parseSections('{"coming":false}').coming).toBe(false)
    expect(parseSections('{"comingMine":false}').comingMine).toBe(false)
    expect(parseSections('{"comingMine":"no"}').comingMine).toBe(true)
  })
  it('keeps the saved kinds of each row, at least one, music off by default in Coming this week', () => {
    expect(parseSections('{"comingKinds":["music","nope","movie"]}').comingKinds).toEqual(['movie', 'music'])
    expect(parseSections('{"topKinds":["show"]}').topKinds).toEqual(['show'])
    // Music left Top watched for Top listened: a saved choice of it alone falls back.
    expect(parseSections('{"topKinds":["music"]}').topKinds).toEqual(['movie', 'show'])
    expect(parseSections('{"recentKinds":[]}').recentKinds).toEqual(['movie', 'show', 'music'])
    expect(parseSections('{"comingKinds":[]}').comingKinds).toEqual(['movie', 'show'])
    expect(parseSections('{"comingKinds":"movie"}').comingKinds).toEqual(['movie', 'show'])
  })
})

describe('homeStats', () => {
  const lib = (kind: Schemas['Library']['kind'], item_count: number, total_size = 0, mix_count = 0) => ({ kind, stats: { item_count, total_size, mix_count } }) as Schemas['Library']
  it('adds up libraries of every server by kind, then the size', () => {
    expect(homeStats([lib('movies', 1200, 2 ** 40), lib('shows', 1), lib('movies', 4, 2 ** 40)])).toEqual(['1,204 movies', '1 show', '2.0 TB'])
  })
  it('leaves out empty kinds and a zero size', () => {
    expect(homeStats([lib('music', 0), lib('other', 3)])).toEqual(['3 videos'])
    expect(homeStats([])).toEqual([])
  })
  it('counts radios after stations', () => {
    expect(homeStats([lib('radio', 2, 0, 3), lib('music', 448)])).toEqual(['448 artists', '2 stations', '3 radios'])
    expect(homeStats([lib('radio', 0, 0, 1)])).toEqual(['1 radio'])
  })
})

describe('libraryCount', () => {
  const lib = (kind: Schemas['Library']['kind'], item_count: number, mix_count?: number) => ({ kind, stats: { item_count, mix_count } }) as Schemas['Library']
  it('names what a library holds, radios after stations', () => {
    expect(libraryCount(lib('movies', 1204))).toBe('1,204 movies')
    expect(libraryCount(lib('radio', 2, 1))).toBe('2 stations · 1 radio')
    expect(libraryCount(lib('radio', 0, 2))).toBe('2 radios')
    expect(libraryCount(lib('radio', 0))).toBe('0 stations')
    expect(libraryCount(lib('radio', 1, undefined))).toBe('1 station')
  })
})

describe('continueRows', () => {
  it('keeps one entry per title across servers, the copy played last, most recent first', () => {
    const played = (id: number, tmdb: string, at: string) => ({ ...item(id, tmdb), last_played_at: at }) as Item
    const rows = continueRows([
      { server: 'a', item: played(1, '603', '2026-01-01') },
      { server: 'b', item: played(7, '603', '2026-03-01') },
      { server: 'a', item: played(2, '604', '2026-02-01') },
    ])
    expect(rows.map((r) => `${r.server}:${r.item.id}`)).toEqual(['b:7', 'a:2'])
  })
})
