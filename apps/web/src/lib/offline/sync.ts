import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { browserCapabilities } from '@/lib/capabilities'
import { absolute, api, entry } from '@/lib/servers'
import { catalog, dropLeaf, type Leaf, leafKey, loadCatalog, type Root, saveLeaf, saveRoot } from './catalog'
import { flushProgress } from './progress'
import { fileName, offlineStore } from './store'

type Manifest = Schemas['OfflineManifest']
type ManifestLeaf = Schemas['OfflineLeaf']

/**
 * What a root's fresh manifest changes on the device: its leaves as they should be (kept bytes and
 * states when the file didn't change), and the leaves to forget (only this root kept them) or to
 * let go of (other roots still keep them).
 */
export function plan(root: Root, manifest: Manifest, held: Leaf[]): { leaves: Leaf[]; forget: Leaf[]; release: Leaf[] } {
  const wanted = new Set(manifest.leaves.map((l) => leafKey(root.server, l.id)))
  const leaves = manifest.leaves.map((item): Leaf => {
    const key = leafKey(root.server, item.id)
    const had = held.find((l) => l.key === key)
    const roots = [...new Set([...(had?.roots ?? []), root.key])]
    const base = { key, server: root.server, roots, item, progress: null, error: null }
    // The same file as before: keep what's there (ready, or bytes to resume from).
    if (had && had.item.version === item.version && had.state !== 'failed' && item.url) return { ...had, roots, item, state: had.state === 'ready' ? 'ready' : 'queued' }
    if (item.failed) return { ...base, state: 'failed', bytes: 0, error: item.failed }
    if (!item.url) return { ...base, state: 'preparing', bytes: 0, progress: item.preparing ?? 0 }
    return { ...base, state: 'queued', bytes: 0 }
  })
  const mine = held.filter((l) => l.roots.includes(root.key) && !wanted.has(l.key))
  return {
    leaves,
    forget: mine.filter((l) => l.roots.length === 1),
    release: mine.filter((l) => l.roots.length > 1).map((l) => ({ ...l, roots: l.roots.filter((r) => r !== root.key) })),
  }
}

/** The device's file of a leaf. */
export const fileOf = (leaf: Leaf) => fileName(leaf.server, leaf.item.id, leaf.item.version)

type KeptSubtitle = Schemas['OfflineSubtitle']
/** The device's file of one of a leaf's subtitles (by language: kept when the choice changes). */
export const subtitleOf = (leaf: Leaf, s: KeptSubtitle) => `${fileOf(leaf)}.${(s.language ?? 'und').replace(/\W/g, '_')}${s.forced ? '.forced' : ''}.vtt`
/** All of a leaf's files on the device: the video and its subtitles. */
export const filesOf = (leaf: Leaf) => [fileOf(leaf), ...(leaf.item.subtitles ?? []).map((s) => subtitleOf(leaf, s))]

async function manifestOf(root: Root): Promise<Manifest> {
  const body = {
    quality: root.quality,
    keep: root.keep ?? undefined,
    audio_languages: root.choices?.audio ?? [],
    subtitles: root.choices?.subtitles ?? 'none',
    subtitle_languages: root.choices?.subtitleLanguages ?? [],
    // Files this player can't play come as copies made for it.
    capabilities: browserCapabilities(),
  }
  const client = api(root.server)
  // A server out of reach can leave it hanging (a tunnel): the sync, and what waits on it, goes on.
  const signal = AbortSignal.timeout(60_000)
  return root.kind === 'playlist'
    ? unwrap(client.POST('/api/v1/offline/playlists/{id}', { params: { path: { id: root.id } }, body, signal }))
    : unwrap(client.POST('/api/v1/offline/items/{id}', { params: { path: { id: root.id } }, body, signal }))
}

let running: Promise<void> | null = null
let again = false
let retry: ReturnType<typeof setTimeout> | undefined

/** Brings every root kept on this device in line with its server, then downloads what's missing. One run at a time. */
export function syncOffline(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await runOnce()
    } while (again)
  })().finally(() => (running = null))
  return running
}

async function runOnce() {
  // The catalog before anything that needs the server: a start without it (away from home, in a
  // tunnel) plays kept titles from the device at once.
  const store = offlineStore()
  if (store) await loadCatalog()
  // Progress made offline next: the manifests' unwatched episodes depend on it.
  await flushProgress()
  if (!store) return
  for (const root of catalog.get().roots) {
    // Its server forgotten here, or its key renewed: asking would only be refused.
    if (!entry(root.server)) {
      if (!root.error) await saveRoot({ ...root, error: 'Its server is no longer on this device' })
      continue
    }
    let manifest: Manifest
    try {
      manifest = await manifestOf(root)
    } catch (e) {
      // Offline, or the server refuses: keep what's there, say why.
      await saveRoot({ ...root, error: (e as Error).message })
      continue
    }
    // Removed meanwhile ("Remove from this device"): nothing of it comes back.
    if (!catalog.get().roots.some((r) => r.key === root.key)) continue
    if (root.error) await saveRoot({ ...root, error: null })
    const { leaves, forget, release } = plan(root, manifest, catalog.get().leaves)
    for (const leaf of forget) {
      for (const name of filesOf(leaf)) await store.remove(name)
      await dropLeaf(leaf.key)
    }
    for (const leaf of release) await saveLeaf(leaf)
    for (const leaf of leaves) {
      const had = catalog.get().leaves.find((l) => l.key === leaf.key)
      // A changed file: the old one goes, with its subtitles; subtitles no longer chosen go too.
      if (had && had.item.version !== leaf.item.version) for (const name of filesOf(had)) await store.remove(name)
      else if (had) {
        const kept = new Set(filesOf(leaf))
        for (const name of filesOf(had)) if (!kept.has(name)) await store.remove(name)
      }
      await saveLeaf(leaf)
    }
  }
  // A copy said ready but not whole on the device (cut short, or gone) is fetched again.
  for (const leaf of catalog.get().leaves.filter((l) => l.state === 'ready')) {
    const bytes = await store.bytes(fileOf(leaf))
    if (bytes !== leaf.item.size) await saveLeaf({ ...leaf, state: 'queued', bytes: Math.min(bytes, leaf.item.size) })
  }
  // Subtitles first (small): each video's, once it has its file to go with.
  for (const leaf of catalog.get().leaves.filter((l) => l.state !== 'failed' && l.item.url)) {
    for (const s of leaf.item.subtitles ?? []) {
      if ((await store.bytes(subtitleOf(leaf, s))) === s.size) continue
      await store.put(subtitleOf(leaf, s), absolute(s.url, leaf.server), s.size, () => {}).catch(() => {})
    }
  }
  // One download at a time: offline copies are big, and playback comes first. Each is looked up
  // again first: one removed meanwhile (or finished by another run) is skipped.
  for (const key of catalog.get().leaves.filter((l) => l.state === 'queued' || l.state === 'downloading').map((l) => l.key)) {
    const leaf = held(key)
    if (leaf && (leaf.state === 'queued' || leaf.state === 'downloading')) await download(leaf)
  }
  // Copies still being made on the server: look again soon.
  clearTimeout(retry)
  if (catalog.get().leaves.some((l) => l.state === 'preparing')) retry = setTimeout(() => void syncOffline(), 15_000)
}

/** A leaf still kept on this device. */
const held = (key: string) => catalog.get().leaves.find((l) => l.key === key)

/** The download under way: its leaf, how to stop it, and when it has let go of its file. */
let inFlight: { key: string; stop: AbortController; done: Promise<void> } | null = null

/** Stops the download of one of these leaves, if one is under way, and waits until it lets go of its file. */
export async function stopDownloads(keys: string[]) {
  const now = inFlight
  if (!now || !keys.includes(now.key)) return
  now.stop.abort()
  await now.done
}

async function download(leaf: Leaf) {
  const stop = new AbortController()
  const done = fetchLeaf(leaf, stop.signal)
  inFlight = { key: leaf.key, stop, done: done.catch(() => {}) }
  try {
    await done
  } finally {
    if (inFlight?.key === leaf.key) inFlight = null
  }
}

async function fetchLeaf(leaf: Leaf, signal: AbortSignal) {
  const store = offlineStore()!
  const url = leaf.item.url
  if (!url) return
  const { free } = await store.usage().catch(() => ({ free: null }))
  const needed = leaf.item.size - leaf.bytes
  if (free != null && needed > free) return void (await saveLeaf({ ...leaf, state: 'failed', error: 'Not enough space on this device.' }))
  let current: Leaf = { ...leaf, state: 'downloading' }
  await saveLeaf(current)
  let saved = Date.now()
  try {
    await store.put(
      fileOf(leaf),
      absolute(url, leaf.server),
      leaf.item.size,
      (bytes) => {
        // Removed while it downloads: nothing is written back.
        if (!held(leaf.key)) return
        current = { ...current, bytes }
        // The page follows it; IndexedDB every few seconds.
        catalog.set((c) => ({ ...c, leaves: c.leaves.map((l) => (l.key === current.key ? current : l)) }))
        if (Date.now() - saved > 3000) {
          saved = Date.now()
          void saveLeaf(current)
        }
      },
      signal,
    )
    if (held(leaf.key)) await saveLeaf({ ...current, bytes: leaf.item.size, state: 'ready' })
  } catch (e) {
    // Stopped because it was removed: its file goes with it. Otherwise the bytes stay, and the
    // next run resumes from them.
    if (!held(leaf.key)) return
    await saveLeaf({ ...current, state: 'queued', error: signal.aborted ? null : (e as Error).message })
  }
}
