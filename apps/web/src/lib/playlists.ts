import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useEvents } from './events'
import { api, useServers } from './servers'
import { createStore } from './store'

export type PlaylistSummary = Schemas['PlaylistSummary']
export type PlaylistRole = 'view' | 'add' | 'edit' | 'manage' | 'owner'

const ROLES: PlaylistRole[] = ['view', 'add', 'edit', 'manage', 'owner']
/** Whether `role` may do what `needed` allows (roles include the ones below them). */
export const can = (role: string, needed: PlaylistRole) => ROLES.indexOf(role as PlaylistRole) >= ROLES.indexOf(needed)

export const ROLE_LABELS: Record<Exclude<PlaylistRole, 'owner'>, string> = {
  view: 'Can play',
  add: 'Can add',
  edit: 'Can add, remove and reorder',
  manage: 'Can also rename and share',
}
export const KIND_LABELS: Record<string, string> = { music: 'Music', movie: 'Movies', episode: 'Episodes', video: 'Video clips' }

/** The kind of media an item counts as for a playlist; albums and artists are music, shows and seasons episodes. */
export function mediaKind(itemKind: string): string | null {
  if (['track', 'album', 'artist'].includes(itemKind)) return 'music'
  if (['episode', 'season', 'show'].includes(itemKind)) return 'episode'
  return itemKind === 'movie' || itemKind === 'video' ? itemKind : null
}

/** Whether people with this role can add `itemKind` to the playlist (smart playlists fill themselves). */
export function accepts(playlist: Pick<PlaylistSummary, 'kind' | 'role' | 'allowed_kinds'>, itemKind: string): boolean {
  const kind = mediaKind(itemKind)
  return playlist.kind !== 'smart' && can(playlist.role, 'add') && !!kind && (!playlist.allowed_kinds || playlist.allowed_kinds.includes(kind))
}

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
    keys.split(' ').filter(Boolean).forEach(loadPlaylists)
  }, [keys])
  useEvents((event) => {
    if (event.type === 'playlist.changed') loadPlaylists(event.server)
  })
  return playlists.use()
}

/** What "Add to playlist…" was asked for: items of one server. */
export type AddRequest = { server: string; items: { id: number; kind: string; title: string }[]; /** Said under the title (e.g. what was left out). */ note?: string }
export const addingToPlaylist = createStore<AddRequest | null>(null)
export const askPlaylist = (request: AddRequest) => addingToPlaylist.set(request)
