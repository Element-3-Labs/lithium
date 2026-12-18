import type { Schemas } from '@lithium/api-client'

type Status = Schemas['WantedStatus']

export type WantedKind = 'movie' | 'show' | 'album'

/** The library kind each wanted kind goes into. */
export const LIBRARY_KIND: Record<WantedKind, string> = { movie: 'movies', show: 'shows', album: 'music' }

/** What each wanted status means to the owner. */
export const WANTED_STATUS: Record<Status, { label: string; tone: string }> = {
  missing: { label: 'Missing', tone: 'text-warning' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  available: { label: 'Available', tone: 'text-success' },
  upgradable: { label: 'Looking for better quality', tone: 'text-muted-foreground' },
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
