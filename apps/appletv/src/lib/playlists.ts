import type { ApiClient, Schemas } from '@lithium/api-client'
import { toEntries, unwrap } from '@lithium/core'
import { addToQueue, playNow } from './queue'
import { createStore } from './store'

type Playable = Schemas['Playable']

/** The person's playlists on this server (their own and shared with them): the sidebar and Playlists follow it. */
export const playlists = createStore<Schemas['PlaylistSummary'][]>([])

/** Reloads them (after a change here). */
export function loadPlaylists(api: ApiClient) {
  return unwrap(api.GET('/api/v1/playlists')).then(playlists.set, () => {})
}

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
