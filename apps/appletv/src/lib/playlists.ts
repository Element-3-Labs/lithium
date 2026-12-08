import type { ApiClient, Schemas } from '@lithium/api-client'
import { isMusic, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { openTitle } from '@/components/ItemMenu'
import { createStore } from './store'

type Playable = Schemas['Playable']

/** The person's playlists on this server (their own and shared with them): the sidebar and Playlists follow it. */
export const playlists = createStore<Schemas['PlaylistSummary'][]>([])

/** Reloads them (after a change here). */
export function loadPlaylists(api: ApiClient) {
  return unwrap(api.GET('/api/v1/playlists')).then(playlists.set, () => {})
}

/**
 * Plays a playlist's items from `index` (web `playNow(toEntries(…))`).
 * shortcut: the play queue comes with music playback (appletv-music): music opens its stub page, and a
 * video plays alone in the player (the queue would go on to the next one).
 */
export function playFrom(key: string, items: Pick<Playable, 'id' | 'kind'>[], index = 0) {
  const item = items[index]
  if (!item) return
  if (isMusic(item.kind)) router.push('/queue')
  else openTitle(`s-${key}-${item.id}`, 'play')
}

/** A playlist's playable items (shuffled, or in order), then `playFrom` them; false when it has none. */
export async function playPlaylist(api: ApiClient, key: string, id: number, shuffle = false): Promise<boolean> {
  const items = await unwrap(api.GET('/api/v1/playlists/{id}/playable', { params: { path: { id }, query: { shuffle } } }))
  playFrom(key, items)
  return items.length > 0
}
