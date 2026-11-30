import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { continueRows, versionLabel } from '../src/lib/sources'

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

describe('version label', () => {
  it('names resolution, HDR and size', () => {
    expect(versionLabel({ width: 3840, height: 1600, hdr: 'HDR10' }, 13_207_024_435)).toBe('4K · HDR · 12 GB')
    expect(versionLabel({ width: 1920, height: 800, hdr: null }, undefined)).toBe('1080p')
    expect(versionLabel({ width: 1280, height: 720 }, undefined)).toBe('720p')
    expect(versionLabel({ width: 720, height: 576 }, undefined)).toBe('576p')
    expect(versionLabel(undefined, undefined)).toBe('')
  })
})
