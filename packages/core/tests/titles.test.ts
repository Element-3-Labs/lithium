import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { bestCopy, childRef, latest, mergeChildren, playChoice, mergeTitles, parseRef, providerRef, titleRef } from '../src/titles'

type Item = Schemas['Item']
const item = (over: Partial<Item>): Item => ({ id: 1, kind: 'movie', title: 'T', external_ids: {}, position: 0, watched: false, last_played_at: null, index_number: null, ...over }) as Item

describe('title references', () => {
  it('picks the best provider id per kind', () => {
    expect(providerRef(item({ external_ids: { imdb: 'tt1', tmdb: '603' } }))).toBe('tmdb-603')
    expect(providerRef(item({ kind: 'show', external_ids: { tmdb: '9', thetvdb: '81189' } }))).toBe('thetvdb-81189')
    expect(providerRef(item({ kind: 'album', external_ids: { musicbrainz: 'abc' } }))).toBe('mb-abc')
    expect(providerRef(item({}))).toBeNull()
    expect(titleRef(item({ id: 7 }), 'claudy')).toBe('s-claudy-7')
  })
  it('reads references back, with seasons and episodes', () => {
    expect(parseRef('tmdb-603')).toEqual({ by: 'provider', provider: 'tmdb', id: '603' })
    expect(parseRef('mb-abc')).toEqual({ by: 'provider', provider: 'musicbrainz', id: 'abc' })
    expect(parseRef(childRef('thetvdb-81189', 2, 5))).toEqual({ by: 'provider', provider: 'thetvdb', id: '81189', season: 2, episode: 5 })
    expect(parseRef(childRef('tvmaze-1', 3))).toEqual({ by: 'provider', provider: 'tvmaze', id: '1', season: 3 })
    expect(parseRef('imdb-tt1254207')).toEqual({ by: 'provider', provider: 'imdb', id: 'tt1254207' })
    expect(parseRef('s-claudy-7')).toEqual({ by: 'server', server: 'claudy', id: 7 })
    expect(parseRef('nope')).toBeNull()
    expect(parseRef('foo-1')).toBeNull()
  })
})

describe('merging', () => {
  it('groups the same title across servers by any shared id', () => {
    const a = { server: 'a', item: item({ id: 1, external_ids: { tmdb: '603' } }) }
    const b = { server: 'b', item: item({ id: 9, external_ids: { imdb: 'tt1', tmdb: '603' } }) }
    const c = { server: 'b', item: item({ id: 3, external_ids: { tmdb: '604' } }) }
    const d = { server: 'a', item: item({ id: 4 }) }
    const e = { server: 'b', item: item({ id: 4 }) }
    expect(mergeTitles([a, c, b, d, e]).map((g) => g.map((s) => `${s.server}${s.item.id}`))).toEqual([['a1', 'b9'], ['b3'], ['a4'], ['b4']])
    // A show and a movie sharing a TMDB number are different titles.
    const show = { server: 'b', item: item({ kind: 'show', external_ids: { tmdb: '603' } }) }
    expect(mergeTitles([a, show])).toHaveLength(2)
  })
  it('merges seasons and episodes by number', () => {
    const merged = mergeChildren([
      { server: 'a', items: [item({ id: 11, index_number: 1 }), item({ id: 12, index_number: 2 })] },
      { server: 'b', items: [item({ id: 21, index_number: 2 }), item({ id: 23, index_number: 3 }), item({ id: 29, title: 'Specials' })] },
    ])
    expect(merged.map((m) => [m.index, m.sources.map((s) => s.server).join('')])).toEqual([
      [1, 'a'],
      [2, 'ab'],
      [3, 'b'],
      [null, 'b'],
    ])
  })
  it('resumes where the person last played', () => {
    const older = { server: 'a', item: item({ position: 600, last_played_at: '2026-11-01T10:00:00Z' }) }
    const newer = { server: 'b', item: item({ position: 30, last_played_at: '2026-11-29T10:00:00Z' }) }
    const done = { server: 'c', item: item({ position: 90, watched: true, last_played_at: '2026-11-30T10:00:00Z' }) }
    expect(latest([older, newer, done])?.server).toBe('b')
    expect(latest([{ server: 'a', item: item({}) }])).toBeUndefined()
  })
})

describe('playChoice', () => {
  const own = { server: 'a', item: item({ id: 1 }) }
  const own2 = { server: 'b', item: item({ id: 2 }) }
  const stream = { server: 'a', item: item({ id: 3 }) }
  const isStream = (s: { item: Item }) => s.item.id === 3
  it("plays the person's own copy over a stream, without asking", () => {
    expect(playChoice([stream, own], isStream)).toEqual({ play: own })
  })
  it('asks between several own copies, listing them first', () => {
    expect(playChoice([stream, own, own2], isStream)).toEqual({ choose: [own, own2, stream] })
  })
  it('plays the stream when it is the only copy', () => {
    expect(playChoice([stream], isStream)).toEqual({ play: stream })
    expect(playChoice([], isStream)).toEqual({})
  })
})

describe('bestCopy', () => {
  const copy = (name: string, c: Partial<{ linked: boolean; reachable: boolean; width: number; height: number; hdr: boolean }>) => ({ name, linked: false, reachable: true, hdr: false, width: 1920, height: 1080, ...c })
  it('own copy first, even when a linked one is better', () => {
    expect(bestCopy([copy('den', { linked: true, width: 3840, height: 2160 }), copy('own', {})])?.name).toBe('own')
  })
  it('then the most pixels, then HDR', () => {
    expect(bestCopy([copy('hd', {}), copy('uhd', { width: 3840, height: 2160 })])?.name).toBe('uhd')
    expect(bestCopy([copy('sdr', {}), copy('hdr', { hdr: true })])?.name).toBe('hdr')
  })
  it('never an unreachable copy', () => {
    expect(bestCopy([copy('own', { reachable: false }), copy('den', { linked: true })])?.name).toBe('den')
    expect(bestCopy([copy('own', { reachable: false })])).toBeUndefined()
  })
})
