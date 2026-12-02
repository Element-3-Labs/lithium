import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import type { Found } from '../src/lib/discover/cache'
import { searchSections } from '../src/lib/searchSections'

type Item = Schemas['Item']
const item = (id: number, tmdb: string, over: Partial<Item> = {}) => ({ id, kind: 'movie', title: `T${id}`, library_id: 1, external_ids: { tmdb }, ...over }) as Item
const found = (tmdb: string): Found => ({ kind: 'movie', ref: `tmdb-${tmdb}`, providerId: tmdb, title: `F${tmdb}`, subtitle: null, poster: null, rating: null })
const own = [{ server: 'a', item: item(1, '603') }]
const streamed = [{ server: 'a', item: item(2, '604', { library_id: 9, stream_state: 'available' }) }]
const waiting = [{ server: 'a', item: item(3, '605', { library_id: 9, stream_state: 'pending' }) }]
const isStream = (s: { item: Item }) => s.item.library_id === 9

describe('searchSections', () => {
  it('puts the person\'s own titles first and leaves them out of the provider titles', () => {
    const { own: mine, more } = searchSections([own, streamed], isStream, [found('603'), found('604'), found('700')])
    expect(mine).toEqual([own])
    expect(more).toEqual([{ title: found('604'), stream: 'stream' }, { title: found('700'), stream: undefined }])
  })
  it('flags a title being checked, and adds streaming titles the providers missed at the end', () => {
    const { more } = searchSections([streamed, waiting], isStream, [found('605')])
    expect(more).toEqual([{ title: found('605'), stream: 'checking' }, { group: streamed }])
  })
  it('keeps a title with an own copy and a stream in the first section', () => {
    const both = [...own, { server: 'b', item: item(4, '603', { library_id: 9, stream_state: 'available' }) }]
    expect(searchSections([both], isStream, [found('603')])).toEqual({ own: [both], more: [] })
  })
})
