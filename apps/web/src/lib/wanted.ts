import type { Schemas } from '@lithium/api-client'
import type { WantedDownloadLine } from '@lithium/core'

export type WantedKind = 'movie' | 'show' | 'album'

/** The library kind each wanted kind goes into. */
export const LIBRARY_KIND: Record<WantedKind, string> = { movie: 'movies', show: 'shows', album: 'music' }

/** The colour of a wanted title's line (`wantedLine`): a failed import in danger, a stalled download in warning. */
export function wantedTone(t: { status: string; monitored: boolean; download?: WantedDownloadLine | null }): string {
  const stage = t.download?.stage
  if (stage === 'import_failed') return 'text-danger'
  if (stage === 'stalled') return 'text-warning'
  if (t.status === 'downloading') return 'text-info'
  if (t.status === 'available') return 'text-success'
  return t.status === 'missing' && t.monitored ? 'text-warning' : 'text-muted-foreground'
}

/** One artist on the Music tab: their wanted albums, and whether they're monitored. */
export type ArtistGroup = {
  name: string
  albums: Schemas['WantedEntry'][]
  monitored?: Schemas['MonitoredArtist']
  itemId?: number | null
  poster?: string | null
}

/** The Music tab's artists: those of the wanted albums and those monitored, by name. */
export function artistGroups(entries: Schemas['WantedEntry'][], monitored: Schemas['MonitoredArtist'][]): ArtistGroup[] {
  const groups = new Map<string, ArtistGroup>()
  const group = (name: string) => {
    const id = name.toLocaleLowerCase()
    if (!groups.has(id)) groups.set(id, { name, albums: [] })
    return groups.get(id)!
  }
  for (const e of entries) {
    const g = group(e.artist || 'Unknown artist')
    g.albums.push(e)
    g.itemId ??= e.artist_item_id
    g.poster ??= e.artist_poster_url
  }
  for (const m of monitored) {
    const g = group(m.name)
    g.monitored = m
    g.itemId ??= m.item_id
    g.poster ??= m.poster_url
  }
  // No library picture: the newest wanted album's cover.
  for (const g of groups.values()) g.poster ??= g.albums.filter((a) => a.poster_url).sort((a, b) => (b.year ?? 0) - (a.year ?? 0))[0]?.poster_url
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/** Whether a wanted title matches Wanted's search (case and accents ignored): by title, or an album's artist. */
export function wantedMatches(entry: Pick<Schemas['WantedEntry'], 'title' | 'artist'>, query: string): boolean {
  const q = fold(query.trim())
  return !q || [entry.title, entry.artist].some((text) => text && fold(text).includes(q))
}

/** The artists matching Wanted's search: by name, with all their albums; else with only their albums that match. */
export function matchingArtists(groups: ArtistGroup[], query: string): ArtistGroup[] {
  const q = fold(query.trim())
  if (!q) return groups
  return groups.flatMap((g) => {
    if (fold(g.name).includes(q)) return [g]
    const albums = g.albums.filter((a) => fold(a.title).includes(q))
    return albums.length ? [{ ...g, albums }] : []
  })
}
