import type { Library } from '@/lib/libraries'

/** A title that can move to another library: a movie, a show or an album. */
export type Movable = { id: number; kind: string; title: string; library_id: number }

/** The library kind that holds each title kind that moves. */
const HOLDS: Record<string, string> = { movie: 'movies', show: 'shows', album: 'music' }

export const isMovable = (kind: string) => kind in HOLDS

/**
 * Where `items` (all of `server`, one kind) can move: the server's folder libraries of their kind,
 * except one that already holds them all.
 */
export function moveTargets(list: Library[], server: string, items: Pick<Movable, 'kind' | 'library_id'>[]): Library[] {
  const kind = items[0]?.kind
  if (!kind || !isMovable(kind) || items.some((i) => i.kind !== kind)) return []
  return list.filter(
    (l) => l.server === server && l.kind === HOLDS[kind] && l.source === 'folders' && l.folders.length > 0 && !items.every((i) => i.library_id === l.id),
  )
}
