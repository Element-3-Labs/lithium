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
