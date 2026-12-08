import type { Schemas } from '@lithium/api-client'
import type { ApiClient } from '@lithium/api-client'
import { type BuiltinKind, unwrap } from '@lithium/core'
import { createStore } from './store'

type Api = ApiClient

/** The person's Favorites and Later on this server (web lib/playlists.ts `builtins`), made the first time they're asked for. */
export const builtins = createStore<Partial<Record<BuiltinKind, Schemas['BuiltinPlaylist']>>>({})

export function loadBuiltins(api: Api) {
  for (const kind of ['favorites', 'later'] as const)
    unwrap(api.GET('/api/v1/playlists/builtin/{kind}', { params: { path: { kind } } })).then((found) => builtins.set((all) => ({ ...all, [kind]: found })), () => {})
}

/** The entry of `item` in Favorites or Later, if it's there. */
export const builtinEntry = (kind: BuiltinKind, item: number) => builtins.get()[kind]?.entries.find((e) => e.item_id === item)

/** Adds `item` to Favorites or Later, or takes it out when it's there. */
export async function toggleBuiltin(api: Api, kind: BuiltinKind, item: number) {
  const playlist = builtins.get()[kind]
  if (!playlist) return
  const entry = builtinEntry(kind, item)
  const path = { params: { path: { id: playlist.id } } }
  await unwrap(entry ? api.DELETE('/api/v1/playlists/{id}/items', { ...path, body: { entry_ids: [entry.entry_id] } }) : api.POST('/api/v1/playlists/{id}/items', { ...path, body: { item_ids: [item] } }))
  loadBuiltins(api)
}
