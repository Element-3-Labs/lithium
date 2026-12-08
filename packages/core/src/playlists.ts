import type { Schemas } from '@lithium/api-client'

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
export function accepts(playlist: Pick<Schemas['PlaylistSummary'], 'kind' | 'role' | 'allowed_kinds'>, itemKind: string): boolean {
  const kind = mediaKind(itemKind)
  return playlist.kind !== 'smart' && can(playlist.role, 'add') && !!kind && (!playlist.allowed_kinds || playlist.allowed_kinds.includes(kind))
}

export type BuiltinKind = 'favorites' | 'later'
/** Kinds Favorites and Later hold item by item (a container would add all it holds). */
export const builtinKinds = ['track', 'movie', 'episode', 'video']
