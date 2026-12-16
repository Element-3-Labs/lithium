import type { Schemas } from '@lithium/api-client'
import { formatEta, plural, unwrap } from '@lithium/core'
import { type ServerEvent, useEvents } from './events'
import { api, inUse, servers } from './servers'
import { track } from './progress'
import { createStore } from './store'

/** A library, with the key of the server it lives on. */
export type Library = Schemas['Library'] & { server: string }

/** `server:id`, unique across servers. */
export const libraryRef = (library: { server: string; id: number }) => `${library.server}:${library.id}`

/** Libraries the person can see on every signed-in server, shared across pages and kept live by events. */
export const libraries = {
  list: createStore<Library[]>([]),
  loaded: createStore(false),
  /** Live scan counts per `server:id`, from `library.scan` progress events. */
  progress: createStore<Record<string, { found: number; processed: number }>>({}),
}

const CACHE_KEY = 'lithium.libraries'

function readCache(): Record<string, Library[]> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, Library[]>
  } catch {
    return {}
  }
}

/** Each server's last list, kept on the device so a server down at startup still lists its libraries. */
function writeCache(fetched: (readonly [string, Library[] | null])[], signedIn: Set<string>) {
  const cache = readCache()
  for (const [key, list] of fetched) if (list) cache[key] = list
  for (const key of Object.keys(cache)) if (!signedIn.has(key)) delete cache[key]
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // A full disk: the next startup lists only the servers that answer.
  }
}

/** Reloads the libraries of one server (or all). A server that can't answer keeps its last list, or the cached one. */
export async function refreshLibraries(only?: string) {
  const targets = servers.get().filter((s) => inUse(s) && (!only || s.key === only))
  const fetched = await Promise.all(
    targets.map(async (server) => {
      try {
        const list = await unwrap(api(server.key).GET('/api/v1/libraries'))
        return [server.key, list.map((library) => ({ ...library, server: server.key }))] as const
      } catch {
        return [server.key, null] as const
      }
    }),
  )
  const signedIn = new Set(servers.get().filter(inUse).map((s) => s.key))
  writeCache(fetched, signedIn)
  const cache = readCache()
  libraries.list.set((current) => {
    const next = current.filter((l) => signedIn.has(l.server))
    let merged = next
    for (const [key, list] of fetched) {
      // A server that didn't answer keeps the list it has here, else the cached one.
      const kept = list ?? (merged.some((l) => l.server === key) ? null : (cache[key] ?? []))
      if (kept) merged = [...merged.filter((l) => l.server !== key), ...kept]
    }
    // Servers in device order, then libraries in each server's order.
    const order = servers.get().map((s) => s.key)
    return merged.sort((a, b) => order.indexOf(a.server) - order.indexOf(b.server))
  })
  libraries.loaded.set(true)
}

function patch(server: string, id: number, change: (library: Library) => Library) {
  libraries.list.set((list) => list.map((library) => (library.server === server && library.id === id ? change(library) : library)))
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** Applies one server event to the shared list; refreshes that server (debounced) when something finished. */
export function applyLibraryEvent(event: ServerEvent) {
  if (!['library.scan', 'metadata.updated', 'metadata.progress', 'artwork.progress', 'pictures.progress', 'genres.progress', 'linked.progress'].includes(event.type)) return
  const id = event.data.library_id as number
  const ref = `${event.server}:${id}`
  if (event.type === 'artwork.progress') {
    patch(event.server, id, (l) => ({ ...l, stats: { ...l.stats, artwork_moving: event.data.remaining as number } }))
    if (event.data.remaining) return
  }
  if (event.type === 'linked.progress') {
    patch(event.server, id, (l) => ({ ...l, stats: { ...l.stats, linked_fetching: event.data.remaining as number, linked_from: event.data.server as string } }))
    if (event.data.remaining) return
  }
  if (event.type === 'genres.progress') {
    patch(event.server, id, (l) => ({ ...l, stats: { ...l.stats, genres_reading: event.data.remaining as number } }))
    if (event.data.remaining) return
  }
  if (event.type === 'pictures.progress') {
    patch(event.server, id, (l) => ({ ...l, stats: { ...l.stats, images_generating: event.data.remaining as number } }))
    if (event.data.remaining) return
  }
  if (event.type === 'metadata.progress') {
    // Live count; the card refreshes when the refresh is done.
    patch(event.server, id, (l) => ({ ...l, stats: { ...l.stats, metadata_refreshing: event.data.remaining as number } }))
    if (event.data.remaining) return
  }
  if (event.type === 'library.scan') {
    if (event.data.state === 'started' || event.data.state === 'progress') patch(event.server, id, (l) => ({ ...l, scanning: true }))
    if (event.data.state === 'progress') {
      libraries.progress.set((p) => ({ ...p, [ref]: { found: event.data.found as number, processed: event.data.processed as number } }))
      return // counts update live; the card refreshes when the scan finishes
    }
    if (event.data.state === 'finished' || event.data.state === 'failed') {
      libraries.progress.set(({ [ref]: _done, ...rest }) => rest)
    }
  }
  clearTimeout(timers.get(event.server))
  timers.set(
    event.server,
    setTimeout(() => void refreshLibraries(event.server).catch(() => {}), 500),
  )
}

/** Keeps the shared list live while the calling component is mounted. */
export function useFollowLibraries() {
  useEvents(applyLibraryEvent)
}

export function useLibraries() {
  return { libraries: libraries.list.use(), loaded: libraries.loaded.use(), progress: libraries.progress.use() }
}

/** Whether a title of `server` comes only from torrents: it lives in a streaming library. */
export const inStreamingLibrary = (list: Library[], server: string, item: { library_id: number }) =>
  list.some((l) => l.server === server && l.id === item.library_id && l.source === 'indexers')

/** {@link inStreamingLibrary}, kept current with the libraries. */
export function useStreamOnly() {
  const list = libraries.list.use()
  return (server: string, item: { library_id: number }) => inStreamingLibrary(list, server, item)
}

/** What a library is busy with, for its sidebar spinner; null when idle. */
/**
 * Everything a library is busy with, how much is left and, once there's a pace, how long: the
 * spinner's card. Every task is counted (finished ones as 0), so a new run starts its own pace.
 */
export function activityDetails(library: Library, scan?: { found: number; processed: number }): string[] {
  const ref = libraryRef(library)
  const { stats } = library
  const line = (task: string, label: string, left: number, unit: string) => {
    const eta = track(`${ref}:${task}`, left)?.eta
    return left > 0 && `${label}: ${plural(left, unit)}${eta != null ? ` · ${formatEta(eta)}` : ' left'}`
  }
  const scanLeft = library.scanning && scan ? Math.max(0, scan.found - scan.processed) : 0
  return [
    library.scanning && (scanLeft > 0 ? line('scan', 'Scanning files', scanLeft, 'file') : 'Scanning files'),
    !library.scanning && line('scan', '', 0, ''),
    line('refresh', 'Refreshing info', stats.metadata_refreshing, 'title'),
    line('fetching', 'Fetching posters and info', stats.metadata_fetching - stats.metadata_waiting_key, 'title'),
    !!stats.metadata_waiting_key && `Waiting for a TMDB key: ${plural(stats.metadata_waiting_key, 'movie')} (Settings → Metadata)`,
    line('linked', `Getting posters from ${stats.linked_from}`, stats.linked_fetching ?? 0, 'title'),
    line('artwork', 'Moving artwork', stats.artwork_moving, 'title'),
    line('pictures', 'Generating pictures', stats.images_generating, 'video'),
    line('genres', 'Reading genres', stats.genres_reading, 'track'),
  ].filter((text): text is string => !!text)
}

export function activity(library: Library): string | null {
  if (library.scanning) return 'Scanning files'
  if (library.stats.metadata_refreshing > 0) return 'Refreshing info'
  // Servers older than 0.9 don't say.
  if ((library.stats.linked_fetching ?? 0) > 0) return `Getting posters from ${library.stats.linked_from}`
  if (library.stats.metadata_fetching > library.stats.metadata_waiting_key) return 'Fetching posters and info'
  if (library.stats.metadata_waiting_key) return 'Waiting for a TMDB key'
  if (library.stats.artwork_moving > 0) return 'Moving artwork'
  if (library.stats.images_generating > 0) return 'Generating pictures'
  if (library.stats.genres_reading > 0) return 'Reading genres'
  return null
}
