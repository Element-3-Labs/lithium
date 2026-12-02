import type { Schemas } from '@lithium/api-client'
import { createStore } from '@/lib/store'
import * as db from './db'

export type Quality = 'original' | '1080p' | '720p'

/** A title or playlist kept offline on this device. */
export type Root = {
  /** `root <server> <item|playlist> <id>` */
  key: string
  server: string
  kind: 'item' | 'playlist'
  id: number
  title: string
  quality: Quality
  /** Shows: the next this many unwatched episodes; null: all. */
  keep: number | null
  /** The last sync's problem with it, shown on the Offline page. */
  error: string | null
}

export type LeafState = 'queued' | 'preparing' | 'downloading' | 'ready' | 'failed'

/** A movie, episode, track or video kept (or being kept): its snapshot and its file on the device. */
export type Leaf = {
  /** `leaf <server> <item id>` */
  key: string
  server: string
  /** The roots that keep it (an album and its artist both can). */
  roots: string[]
  /** What the server sent: the item with its album and artist, and the file's version. */
  item: Schemas['OfflineLeaf']
  state: LeafState
  /** Bytes on the device so far. */
  bytes: number
  /** Preparing on the server: how far (0–1). */
  progress: number | null
  error: string | null
}

export const rootKey = (server: string, kind: Root['kind'], id: number) => `root ${server} ${kind} ${id}`
export const leafKey = (server: string, itemId: number) => `leaf ${server} ${itemId}`

/** The catalog in memory (loaded once), for the UI and the player; every change is written to IndexedDB. */
export const catalog = createStore<{ loaded: boolean; roots: Root[]; leaves: Leaf[] }>({ loaded: false, roots: [], leaves: [] })

let loading: Promise<void> | null = null
/** Loads the catalog (once); without IndexedDB it stays empty. */
export function loadCatalog(): Promise<void> {
  loading ??= Promise.all([db.all<Root>('root '), db.all<Leaf>('leaf ')]).then(
    ([roots, leaves]) => catalog.set({ loaded: true, roots, leaves }),
    () => catalog.set((c) => ({ ...c, loaded: true })),
  )
  return loading
}

export async function saveRoot(root: Root) {
  catalog.set((c) => ({ ...c, roots: [...c.roots.filter((r) => r.key !== root.key), root] }))
  await db.put(root.key, root)
}

export async function dropRoot(key: string) {
  catalog.set((c) => ({ ...c, roots: c.roots.filter((r) => r.key !== key) }))
  await db.remove(key)
}

export async function saveLeaf(leaf: Leaf) {
  catalog.set((c) => ({ ...c, leaves: [...c.leaves.filter((l) => l.key !== leaf.key), leaf] }))
  await db.put(leaf.key, leaf)
}

export async function dropLeaf(key: string) {
  catalog.set((c) => ({ ...c, leaves: c.leaves.filter((l) => l.key !== key) }))
  await db.remove(key)
}

/** The ready copy of item `itemId` on `server`, if this device keeps it. */
export function readyLeaf(server: string, itemId: number): Leaf | undefined {
  const leaf = catalog.get().leaves.find((l) => l.key === leafKey(server, itemId))
  return leaf?.state === 'ready' ? leaf : undefined
}
