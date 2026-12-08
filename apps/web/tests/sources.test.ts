import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { continueRows } from '../src/lib/sources'

type Item = Schemas['Item']
const item = (over: Partial<Item>): Item => ({ id: 1, kind: 'movie', title: 'T', external_ids: {}, position: 10, watched: false, last_played_at: null, ...over }) as Item

describe('continue watching', () => {
  it('keeps the most recent copy of each title, most recent first', () => {
    const rows = continueRows([
      { server: 'a', item: item({ id: 1, external_ids: { tmdb: '1' }, last_played_at: '2026-01-01' }) },
      { server: 'a', item: item({ id: 2, last_played_at: '2026-01-02' }) },
      { server: 'b', item: item({ id: 9, external_ids: { tmdb: '1' }, last_played_at: '2026-01-03' }) },
    ])
    expect(rows.map((r) => `${r.server}${r.item.id}`)).toEqual(['b9', 'a2'])
  })
})
