/**
 * CarPlay and Android Auto: what the car's screen lists. The phone apps' native side asks for a
 * node's children and plays a node; the web app answers from the active server (`lib/car.ts`).
 * Ids are `recent`, `playlists`, `artists`, `radios`, or `<kind>:<key>` for a title.
 */

export type CarNode = {
  id: string
  title: string
  subtitle?: string
  /** An absolute image URL. */
  artwork?: string
  /** Opens a list of its own. */
  browsable: boolean
  /** Plays when picked. */
  playable: boolean
}

/** What a `<kind>:<key>` id names. */
export type CarKind = 'artist' | 'album' | 'playlist' | 'mix' | 'station' | 'suggested'

export const CAR_ROOT: CarNode[] = [
  { id: 'recent', title: 'Recently played', browsable: true, playable: false },
  { id: 'playlists', title: 'Playlists', browsable: true, playable: false },
  { id: 'artists', title: 'Artists', browsable: true, playable: false },
  { id: 'radios', title: 'Radios', browsable: true, playable: false },
]

const KINDS: CarKind[] = ['artist', 'album', 'playlist', 'mix', 'station', 'suggested']

export const carId = (kind: CarKind, key: string | number) => `${kind}:${key}`

/** The title an id names; null for the root's lists and anything else. */
export function carRef(id: string): { kind: CarKind; key: string } | null {
  const at = id.indexOf(':')
  const kind = id.slice(0, at) as CarKind
  const key = id.slice(at + 1)
  return at > 0 && key && KINDS.includes(kind) ? { kind, key } : null
}

/** The numeric key of an id of `kind`, or null. */
export function carNumber(id: string, kind: CarKind): number | null {
  const ref = carRef(id)
  const n = ref?.kind === kind ? Number(ref.key) : NaN
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** A library title as a car node: an artist opens its albums, anything else plays. */
export function carItem(item: { id: number; kind: string; title: string; year?: number | null; poster_url?: string | null; show_title?: string | null }, artwork: (path: string) => string): CarNode {
  const kind: CarKind = item.kind === 'artist' ? 'artist' : item.kind === 'mix' ? 'mix' : item.kind === 'station' ? 'station' : 'album'
  const subtitle = item.kind === 'album' ? [item.show_title, item.year].filter(Boolean).join(' · ') : item.kind === 'mix' ? 'Radio' : undefined
  return {
    id: carId(kind, item.id),
    title: item.title,
    ...(subtitle ? { subtitle } : {}),
    ...(item.poster_url ? { artwork: artwork(item.poster_url) } : {}),
    browsable: kind === 'artist',
    playable: kind !== 'artist',
  }
}
