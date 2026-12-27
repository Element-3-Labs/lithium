import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const store = { url: vi.fn(async () => 'file://copy') }
const leaf = { key: 'leaf s 1', server: 's', item: { id: 1, kind: 'track', version: 'v1', size: 100 }, state: 'ready' }
let load: () => Promise<void>
let held: unknown

vi.mock('../src/lib/offline/store', () => ({ offlineStore: () => store, fileName: () => 'copy' }))
vi.mock('../src/lib/offline/sync', () => ({ fileOf: () => 'copy', subtitleOf: () => 'subtitle' }))
vi.mock('../src/lib/offline/catalog', () => ({ loadCatalog: () => load(), readyLeaf: () => held }))

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  held = undefined
})
afterEach(() => vi.useRealTimers())

it('plays the copy once the catalog is read', async () => {
  load = async () => void (held = leaf)
  const { localSession } = await import('../src/lib/offline/player')
  expect(await localSession('s', 1)).toMatchObject({ session_id: 'local', url: 'file://copy' })
})

it('goes on without a catalog that never comes, 2 s once, and uses it if it comes later', async () => {
  load = () => new Promise(() => {})
  const { localSession } = await import('../src/lib/offline/player')
  const done = vi.fn()
  const first = localSession('s', 1).then(done)
  await vi.advanceTimersByTimeAsync(1900)
  expect(done).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  await first
  expect(done).toHaveBeenCalledWith(null)
  // No more waiting for the next song.
  expect(await localSession('s', 1)).toBeNull()
  held = leaf
  expect(await localSession('s', 1)).toMatchObject({ session_id: 'local' })
})
