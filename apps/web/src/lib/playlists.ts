import type { Schemas } from '@lithium/api-client'
import { type BuiltinKind, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useEvents } from './events'
import { api, useServers } from './servers'
import { createStore } from './store'

export type PlaylistSummary = Schemas['PlaylistSummary']
export { accepts, type BuiltinKind, builtinKinds, can, KIND_LABELS, mediaKind, type PlaylistRole, ROLE_LABELS } from '@lithium/core'

export const playlistPath = (server: string, id: number) => `/playlists/${encodeURIComponent(server)}/${id}`

/** Each signed-in server's playlists (the person's own and shared with them), by server key. */
export const playlists = createStore<Record<string, PlaylistSummary[]>>({})
const pending = new Map<string, ReturnType<typeof setTimeout>>()

/** Reloads a server's playlists (bursts of changes load once). */
export function loadPlaylists(server: string) {
  clearTimeout(pending.get(server))
  pending.set(
    server,
    setTimeout(() => {
      unwrap(api(server).GET('/api/v1/playlists'))
        .then((list) => playlists.set((all) => ({ ...all, [server]: list })))
        .catch(() => {})
    }, 150),
  )
}

/** The playlists of every signed-in server, kept current as they change. */
export function usePlaylists() {
  const keys = useServers()
    .map((s) => s.key)
    .join(' ')
  useEffect(() => {
    keys.split(' ').filter(Boolean).forEach((key) => (loadPlaylists(key), loadBuiltins(key)))
  }, [keys])
  useEvents((event) => {
    if (event.type !== 'playlist.changed') return
    loadPlaylists(event.server)
    const mine = builtins.get()[event.server]
    if (mine && Object.values(mine).some((b) => b.id === event.data.id)) loadBuiltins(event.server)
  })
  return playlists.use()
}

/** What "Add to playlist…" was asked for: items of one server. */
export type AddRequest = { server: string; items: { id: number; kind: string; title: string }[]; /** Said under the title (e.g. what was left out). */ note?: string }
export const addingToPlaylist = createStore<AddRequest | null>(null)
export const askPlaylist = (request: AddRequest) => addingToPlaylist.set(request)

type Builtin = Schemas['BuiltinPlaylist']
/** Each server's Favorites and Later of the person (made the first time they're asked for). */
export const builtins = createStore<Record<string, Partial<Record<BuiltinKind, Builtin>>>>({})

export function loadBuiltins(server: string) {
  for (const kind of ['favorites', 'later'] as const) {
    unwrap(api(server).GET('/api/v1/playlists/builtin/{kind}', { params: { path: { kind } } }))
      .then((found) => {
        builtins.set((all) => ({ ...all, [server]: { ...all[server], [kind]: found } }))
        // Just made: the list loaded before it doesn't have it yet.
        if (!playlists.get()[server]?.some((p) => p.id === found.id)) loadPlaylists(server)
      })
      .catch(() => {})
  }
}

/** The entry of `item` in the person's Favorites or Later on `server`, if it's there. */
export const builtinEntry = (server: string, kind: BuiltinKind, item: number) => builtins.get()[server]?.[kind]?.entries.find((e) => e.item_id === item)

/** Adds `item` to Favorites or Later, or takes it out when it's there. */
export async function toggleBuiltin(server: string, kind: BuiltinKind, item: number) {
  const playlist = builtins.get()[server]?.[kind]
  if (!playlist) return
  const entry = builtinEntry(server, kind, item)
  const path = { params: { path: { id: playlist.id } } }
  await unwrap(
    entry
      ? api(server).DELETE('/api/v1/playlists/{id}/items', { ...path, body: { entry_ids: [entry.entry_id] } })
      : api(server).POST('/api/v1/playlists/{id}/items', { ...path, body: { item_ids: [item] } }),
  )
  loadBuiltins(server)
  loadPlaylists(server)
}
