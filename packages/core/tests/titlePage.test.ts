import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { coverShape, nextUpLabel, pickEpisode, titleFacts, watchedLabel } from '../src/titlePage'
import type { MergedChild } from '../src/titles'

type Item = Schemas['Item']
const item = (over: Partial<Item>): Item => ({ id: 1, kind: 'episode', title: 'E', external_ids: {}, position: 0, watched: false, last_played_at: null, index_number: null, ...over }) as Item
const child = (index: number, over: Partial<Item> = {}): MergedChild => ({ index, title: `E${index}`, sources: [{ server: 'a', item: item({ id: index, index_number: index, ...over }) }] })

describe('title page', () => {
  it('lists the facts, counting children merged across servers', () => {
    const detail = { kind: 'season', year: 2008, runtime: null, studios: ['AMC', 'Sony'], index_number: 1, air_date: null, child_count: 7, genres: ['Drama', 'Crime', 'Thriller', 'Western'] } as unknown as Schemas['ItemDetail']
    expect(titleFacts(detail, 9)).toEqual(['2008', 'AMC', '9 episodes', 'Drama', 'Crime', 'Thriller'])
    const movie = { ...detail, kind: 'movie', runtime: 170, child_count: 0, studios: [], genres: [] } as unknown as Schemas['ItemDetail']
    expect(titleFacts(movie, 0)).toEqual(['2008', '2 h 50 min'])
  })
  it('shapes covers by kind', () => {
    expect([coverShape('artist'), coverShape('album'), coverShape('episode'), coverShape('show')]).toEqual(['round', 'square', 'video', 'poster'])
  })
  it('plays the episode in progress, else the first unwatched, else the first', () => {
    const resumed = child(3, { position: 60, last_played_at: '2026-01-01' })
    expect(pickEpisode([child(1, { watched: true }), child(2), resumed])).toBe(resumed)
    expect(pickEpisode([child(1, { watched: true }), child(2)])?.index).toBe(2)
    expect(pickEpisode([child(1, { watched: true })])?.index).toBe(1)
    expect(pickEpisode([])).toBeNull()
  })
  it('names the next episode and what marking does', () => {
    expect(nextUpLabel(child(2), 1)).toBe('Play S1 · E2')
    expect(nextUpLabel(child(2, { position: 125, last_played_at: '2026-01-01' }), 1)).toBe('Resume S1 · E2 from 2:05')
    expect(nextUpLabel(child(2), null)).toBe('Play E2')
    expect([watchedLabel(true, true), watchedLabel(false, true), watchedLabel(false, false)]).toEqual(['Mark unwatched', 'Mark watched', 'Mark all watched'])
  })
})
