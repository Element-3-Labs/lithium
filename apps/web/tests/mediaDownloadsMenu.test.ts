import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { itemActions } from '../src/components/ItemMenu'
import { servers } from '../src/lib/servers'

const movie = (can_download: boolean) => ({ id: 1, library_id: 1, kind: 'movie', title: 'Heat', can_download }) as Schemas['Item']
const labels = (item: Schemas['Item']) => itemActions(item, 's', 'tmdb-949', { navigate: () => {}, admin: false }).map((a) => a.label)

describe('Download in an item menu', () => {
  it('follows the item, whose library may turn downloads off', () => {
    servers.set([{ key: 's', url: '', name: 'S', user: { can_download: true } } as never])
    expect(labels(movie(true))).toContain('Download')
    expect(labels(movie(false))).not.toContain('Download')
  })
  it('is gone when the person may not download from the server', () => {
    servers.set([{ key: 's', url: '', name: 'S', user: { can_download: false } } as never])
    expect(labels(movie(true))).not.toContain('Download')
  })
})

describe('Mark watched and unwatched in an item menu', () => {
  const state = (watched: boolean, position: number) => labels({ ...movie(false), watched, position })
  it('offers what changes the item: watched until watched, unwatched once watched or started', () => {
    expect(state(false, 0)).toContain('Mark watched')
    expect(state(false, 0)).not.toContain('Mark unwatched')
    expect(state(false, 600)).toEqual(expect.arrayContaining(['Mark watched', 'Mark unwatched']))
    expect(state(true, 0)).toContain('Mark unwatched')
    expect(state(true, 0)).not.toContain('Mark watched')
  })
  it('clips get them too, music never', () => {
    const clip = { id: 2, library_id: 1, kind: 'video', title: 'Clip', can_download: false, watched: false, position: 30 } as Schemas['Item']
    expect(labels(clip)).toEqual(expect.arrayContaining(['Play next', 'Mark watched', 'Mark unwatched']))
    expect(labels({ ...clip, kind: 'track' })).not.toContain('Mark watched')
  })
})
