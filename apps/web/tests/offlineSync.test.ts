import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import type { Leaf, Root } from '../src/lib/offline/catalog'
import { plan } from '../src/lib/offline/sync'

type ManifestLeaf = Schemas['OfflineLeaf']
const root: Root = { key: 'root s item 1', server: 's', kind: 'item', id: 1, title: 'Album', quality: 'original', keep: null, error: null }
const item = (id: number, over: Partial<ManifestLeaf> = {}) => ({ id, title: `T${id}`, version: 'v1', size: 100, url: `/api/v1/download/${id}`, file_id: id, ...over }) as ManifestLeaf
const held = (id: number, over: Partial<Leaf> = {}): Leaf => ({ key: `leaf s ${id}`, server: 's', roots: [root.key], item: item(id), state: 'ready', bytes: 100, progress: null, error: null, ...over })

describe('offline plan', () => {
  it('queues new titles and keeps ready ones', () => {
    const { leaves, forget, release } = plan(root, { leaves: [item(1), item(2)] }, [held(1)])
    expect(leaves.map((l) => [l.key, l.state])).toEqual([['leaf s 1', 'ready'], ['leaf s 2', 'queued']])
    expect(forget).toEqual([])
    expect(release).toEqual([])
  })
  it('downloads a changed file again, resumes a partial one, and follows copies being made', () => {
    const { leaves } = plan(root, { leaves: [item(1, { version: 'v2' }), item(2), item(3, { url: null, preparing: 0.4 })] }, [held(1), held(2, { state: 'downloading', bytes: 40 })])
    expect(leaves.map((l) => [l.state, l.bytes, l.progress])).toEqual([['queued', 0, null], ['queued', 40, null], ['preparing', 0, 0.4]])
  })
  it('forgets titles only this root kept, and lets go of titles another root keeps', () => {
    const other = 'root s item 9'
    const { forget, release } = plan(root, { leaves: [] }, [held(1), held(2, { roots: [root.key, other] }), held(3, { roots: [other] })])
    expect(forget.map((l) => l.key)).toEqual(['leaf s 1'])
    expect(release.map((l) => [l.key, l.roots])).toEqual([['leaf s 2', [other]]])
  })
  it('says why a copy failed', () => {
    const { leaves } = plan(root, { leaves: [item(1, { url: null, failed: 'no space on the server' })] }, [])
    expect(leaves[0]).toMatchObject({ state: 'failed', error: 'no space on the server' })
  })
})
