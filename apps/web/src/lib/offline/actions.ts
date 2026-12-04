import { createStore } from '@/lib/store'
import { catalog, dropLeaf, dropRoot, offlineReady, type Quality, type Root, rootKey, saveLeaf, saveRoot, type VideoChoices } from './catalog'
import { offlineStore } from './store'
import { filesOf, plan, stopDownloads, syncOffline } from './sync'

/**
 * This device's offline choices: the quality of videos (null until asked once), how many unwatched
 * episodes a show keeps (null: all), and the last languages and subtitles chosen for a video.
 */
type Prefs = { quality: Quality | null; keep: number | null; choices: VideoChoices | null }
const KEY = 'lithium-offline'

function read(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return {
      quality: saved.quality === 'original' || saved.quality === '1080p' || saved.quality === '720p' ? saved.quality : null,
      keep: saved.keep === null || (typeof saved.keep === 'number' && saved.keep > 0) ? saved.keep : 5,
      choices: saved.choices && Array.isArray(saved.choices.audio) ? saved.choices : null,
    }
  } catch {
    return { quality: null, keep: 5, choices: null }
  }
}

export const offlinePrefs = createStore<Prefs>(read())

export function setOfflinePrefs(change: Partial<Prefs>) {
  offlinePrefs.set((p) => ({ ...p, ...change }))
  try {
    localStorage.setItem(KEY, JSON.stringify(offlinePrefs.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

/** Whether this device can keep titles offline (its storage is there). */
export const offlineSupported = () => offlineStore() !== null

/** Keeps a title or playlist on this device, and starts downloading it. */
export async function keepOffline(server: string, kind: Root['kind'], id: number, title: string, quality: Quality, choices: VideoChoices | null = offlinePrefs.get().choices) {
  const key = rootKey(server, kind, id)
  await saveRoot({ key, server, kind, id, title, quality, keep: offlinePrefs.get().keep, choices, error: null })
  void syncOffline()
}

/** Stops keeping a root: its files go, except those another root keeps. */
export async function removeOffline(key: string) {
  const root = catalog.get().roots.find((r) => r.key === key)
  if (!root) return
  const { forget, release } = plan(root, { leaves: [] }, catalog.get().leaves)
  // Out of the catalog first (a download under way then writes nothing back), then the download
  // under way stops and lets go of its file, which goes with the others.
  await dropRoot(key)
  for (const leaf of forget) await dropLeaf(leaf.key)
  await stopDownloads(forget.map((l) => l.key))
  for (const leaf of forget) for (const name of filesOf(leaf)) await offlineStore()?.remove(name)
  for (const leaf of release) await saveLeaf(leaf)
}

/** How far a root is: its leaves ready, all, and bytes held of the total. */
export function rootProgress(key: string) {
  const leaves = catalog.get().leaves.filter((l) => l.roots.includes(key))
  return {
    ready: leaves.filter((l) => l.state === 'ready').length,
    total: leaves.length,
    bytes: leaves.reduce((sum, l) => sum + (l.state === 'ready' ? l.item.size : l.bytes), 0),
    size: leaves.reduce((sum, l) => sum + l.item.size, 0),
    failed: leaves.find((l) => l.state === 'failed')?.error ?? null,
  }
}

/** Whether item `itemId` of `server` is on this device, ready to play (itself, or everything its root holds). */
export function keptOffline(server: string, itemId: number): boolean {
  return offlineReady.get().has(`${server} ${itemId}`)
}
