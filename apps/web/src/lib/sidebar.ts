import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { api, useServers } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { synced } from '@/lib/userSync'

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

/** By server key: the person's sidebar there (the default until loaded). */
const saved = createStore<Record<string, SidebarPrefs>>({})
const loading = new Set<string>()
let saving: ReturnType<typeof setTimeout> | undefined

/** The server the sidebar is read from and saved to: the person's first signed-in one (sync copies it to the others). */
function useHome(): string | null {
  return useServers()[0]?.key ?? null
}

/** The person's sidebar and how to change it (saved a moment later, so dragging doesn't flood). */
export function useSidebar(): [SidebarPrefs, (next: SidebarPrefs) => void] {
  const home = useHome()
  const all = saved.use()
  // Loaded again after a sync round brought something (another device or server changed it).
  const round = synced.use()
  useEffect(() => {
    const load = home && `${home} ${round}`
    if (!home || !load || loading.has(load)) return
    loading.add(load)
    void unwrap(api(home).GET('/api/v1/me/sidebar')).then(
      (prefs) => saved.set((s) => ({ ...s, [home]: { ...DEFAULT_SIDEBAR, ...prefs } })),
      () => loading.delete(load),
    )
  }, [home, round])
  const set = (next: SidebarPrefs) => {
    if (!home) return
    saved.set((s) => ({ ...s, [home]: next }))
    clearTimeout(saving)
    saving = setTimeout(() => void unwrap(api(home).PUT('/api/v1/me/sidebar', { body: next })).catch(() => {}), 400)
  }
  return [(home && all[home]) || DEFAULT_SIDEBAR, set]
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
