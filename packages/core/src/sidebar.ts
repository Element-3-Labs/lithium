import type { Schemas } from '@lithium/api-client'

/** A person's sidebar: entry ids in their order, the hidden ones, Playlists open or folded. */
export type SidebarPrefs = Required<Schemas['Sidebar']>
export const DEFAULT_SIDEBAR: SidebarPrefs = { order: [], hidden: [], playlists_open: true }

/** Entry ids: `home`, `playlists`, and `lib:<server>:<id>` for a library. */
export const libraryEntry = (server: string, id: number) => `lib:${server}:${id}`

/**
 * The entries in the person's order (ids they never placed follow, in the default order), and the
 * ones they show. Ids of entries that no longer exist are dropped.
 */
export function arrange<T extends { id: string }>(entries: T[], prefs: SidebarPrefs): { all: T[]; shown: T[] } {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const placed = prefs.order.flatMap((id) => byId.get(id) ?? [])
  const all = [...placed, ...entries.filter((e) => !prefs.order.includes(e.id))]
  return { all, shown: all.filter((e) => !prefs.hidden.includes(e.id)) }
}

/** Moves entry `id` by `by` places within `ids` (the full arranged order), as the new order to keep. */
export function moved(ids: string[], id: string, by: number): string[] {
  const from = ids.indexOf(id)
  const to = Math.max(0, Math.min(ids.length - 1, from + by))
  if (from < 0 || from === to) return ids
  const next = [...ids]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
