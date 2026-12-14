import type { Schemas } from '@lithium/api-client'
import { createStore } from '@/lib/store'
import * as db from './db'

export type Quality = 'original' | '1080p' | '720p'

/** What a video keeps: its audio languages (the first plays by default) and subtitles. */
export type VideoChoices = { audio: string[]; subtitles: 'none' | 'forced' | 'chosen'; subtitleLanguages: string[] }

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
  /** Videos: the languages and subtitles kept (absent: one audio track, no subtitles). */
  choices?: VideoChoices | null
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

/**
 * What's ready on this device, as `server itemId` keys: ready leaves, and titles whose whole root
 * is ready. It changes only when a title becomes ready or goes (not on each downloaded chunk), so
 * long lists that show Offline badges listen to it, not to the catalog.
 */
export const offlineReady = createStore<Set<string>>(new Set())

function refreshReady() {
  const { roots, leaves } = catalog.get()
  const ready = new Set(leaves.filter((l) => l.state === 'ready').map((l) => `${l.server} ${l.item.id}`))
  for (const root of roots) {
    const held = leaves.filter((l) => l.roots.includes(root.key))
    if (root.kind === 'item' && held.length && held.every((l) => l.state === 'ready')) ready.add(`${root.server} ${root.id}`)
  }
  const was = offlineReady.get()
  if (ready.size !== was.size || [...ready].some((k) => !was.has(k))) offlineReady.set(ready)
}

let loading: Promise<void> | null = null
/** Loads the catalog (once); without IndexedDB it stays empty. */
export function loadCatalog(): Promise<void> {
  loading ??= Promise.all([db.all<Root>('root '), db.all<Leaf>('leaf ')]).then(
    ([roots, leaves]) => {
      // Kept meanwhile (pressed while the device's list loaded): added to it, not lost.
      catalog.set((c) => ({
        loaded: true,
        roots: [...roots.filter((r) => !c.roots.some((m) => m.key === r.key)), ...c.roots],
        leaves: [...leaves.filter((l) => !c.leaves.some((m) => m.key === l.key)), ...c.leaves],
      }))
      refreshReady()
    },
    () => catalog.set((c) => ({ ...c, loaded: true })),
  )
  return loading
}

export async function saveRoot(root: Root) {
  catalog.set((c) => ({ ...c, roots: [...c.roots.filter((r) => r.key !== root.key), root] }))
  refreshReady()
  await db.put(root.key, root)
}

export async function dropRoot(key: string) {
  catalog.set((c) => ({ ...c, roots: c.roots.filter((r) => r.key !== key) }))
  refreshReady()
  await db.remove(key)
}

export async function saveLeaf(leaf: Leaf) {
  catalog.set((c) => ({ ...c, leaves: [...c.leaves.filter((l) => l.key !== leaf.key), leaf] }))
  refreshReady()
  await db.put(leaf.key, leaf)
}

export async function dropLeaf(key: string) {
  catalog.set((c) => ({ ...c, leaves: c.leaves.filter((l) => l.key !== key) }))
  refreshReady()
  await db.remove(key)
}

/** The ready copy of item `itemId` on `server`, if this device keeps it. */
export function readyLeaf(server: string, itemId: number): Leaf | undefined {
  const leaf = catalog.get().leaves.find((l) => l.key === leafKey(server, itemId))
  return leaf?.state === 'ready' ? leaf : undefined
}
