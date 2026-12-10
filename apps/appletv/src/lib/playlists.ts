import type { ApiClient, Schemas } from '@lithium/api-client'
import { toEntries, unwrap } from '@lithium/core'
import { addToQueue, playNow } from './queue'
import { createStore } from './store'

type Playable = Schemas['Playable']

/** The person's playlists by server key (their own and shared with them): the sidebar and Playlists follow it. */
export const playlists = createStore<Record<string, Schemas['PlaylistSummary'][]>>({})

/** Reloads server `key`'s (after a change here). */
export function loadPlaylists(api: ApiClient, key: string) {
  return unwrap(api.GET('/api/v1/playlists')).then((list) => playlists.set((all) => ({ ...all, [key]: list })), () => {})
}

/** A playlist's page on server `key` (web playlistPath): the page asks that server. */
export const playlistHref = (key: string, id: number, params: Record<string, string> = {}) => ({ pathname: '/playlists/[id]' as const, params: { id: String(id), server: key, ...params } })

/** Plays a playlist's items from `index` (web `playNow(toEntries(…), index)`). */
export function playFrom(key: string, items: Playable[], index = 0) {
  playNow(toEntries(key, items), index)
}

/** A playlist's playable items (shuffled, or in order), then `playFrom` them (or added to the queue); false when it has none. */
export async function playPlaylist(api: ApiClient, key: string, id: number, shuffle = false, add = false): Promise<boolean> {
  const items = await unwrap(api.GET('/api/v1/playlists/{id}/playable', { params: { path: { id }, query: { shuffle } } }))
  if (add) addToQueue(toEntries(key, items))
  else playFrom(key, items)
  return items.length > 0
}
