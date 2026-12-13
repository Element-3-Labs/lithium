import type { Schemas } from '@lithium/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { itemActions } from '../src/components/ItemMenu'
import { libraries } from '../src/lib/libraries'
import { servers } from '../src/lib/servers'

const item = (kind: string, parent_id: number | null = 20) => ({ id: 10, library_id: 3, parent_id, kind, title: 'T', can_download: false, watched: false, position: 0 }) as Schemas['Item']
const goTo = (it: Schemas['Item'], here?: string) =>
  itemActions(it, 's', 'tmdb-1', { navigate: () => {}, admin: false, here })
    .map((a) => a.label)
    .filter((l) => l.startsWith('Go to'))

describe('Go to in an item menu', () => {
  beforeEach(() => {
    servers.set([{ key: 's', url: '', name: 'S', user: { can_download: false } } as never])
    libraries.list.set([{ server: 's', id: 3, name: 'Movies' } as never])
  })

  it('goes up each level, then to the library by its name', () => {
    expect(goTo(item('track'))).toEqual(['Go to album', 'Go to artist', 'Go to Movies'])
    expect(goTo(item('album'))).toEqual(['Go to artist', 'Go to Movies'])
    expect(goTo(item('episode'))).toEqual(['Go to season', 'Go to show', 'Go to Movies'])
    expect(goTo(item('season'))).toEqual(['Go to show', 'Go to Movies'])
    for (const kind of ['movie', 'show', 'artist', 'video']) expect(goTo(item(kind, null))).toEqual(['Go to Movies'])
  })

  it('not to the library shown, and "library" until the list is in', () => {
    expect(goTo(item('movie', null), '/libraries/s/3')).toEqual([])
    libraries.list.set([])
    expect(goTo(item('movie', null))).toEqual(['Go to library'])
  })

  it('reads the parent for the level above it', async () => {
    const navigate = vi.fn()
    servers.set([{ key: 's', url: 'http://s', name: 'S', user: { can_download: false } } as never])
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 20, parent_id: 30, title: 'Season 1' }), { headers: { 'content-type': 'application/json' } })))
    itemActions(item('episode'), 's', 'tmdb-1', { navigate, admin: false }).find((a) => a.label === 'Go to show')!.onSelect()
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/title/s-s-30'))
    vi.unstubAllGlobals()
  })
})
