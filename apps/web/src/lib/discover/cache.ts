/** Answers kept for this long; the providers' lists change at most daily. */
const LIFETIME = 6 * 60 * 60 * 1000
const entries = new Map<string, { at: number; value: Promise<unknown> }>()

/** `load()`'s answer for `key`, shared while fresh; a failure isn't kept. */
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key)
  if (hit && Date.now() - hit.at < LIFETIME) return hit.value as Promise<T>
  for (const [k, e] of entries) if (Date.now() - e.at >= LIFETIME) entries.delete(k)
  const value = load()
  entries.set(key, { at: Date.now(), value })
  value.catch(() => entries.get(key)?.value === value && entries.delete(key))
  return value
}

/** JSON of a GET; `null` on 404. */
export async function getJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const response = await fetch(url, init)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`)
  return (await response.json()) as T
}

/** A title from a provider, as Discover shows it. */
export type Found = {
  /** `movie`, `show`, `album` or `artist`. */
  kind: 'movie' | 'show' | 'album' | 'artist'
  /** Its title page: `tmdb-603`, `thetvdb-81189`, `tvmaze-169`, `mb-<mbid>`. */
  ref: string
  /** The id a request takes (TMDB, TVmaze, MusicBrainz); TheTVDB for TMDB shows (looked up on request). */
  providerId: string
  title: string
  /** The year, the artist or the network. */
  subtitle: string | null
  poster: string | null
  /** Out of 10. */
  rating: number | null
}

/** A cast member of a title that isn't here. */
export type CastMember = { name: string; character: string; photo: string | null }

/** Details of a title no server has, from the providers. */
export type Detail = {
  kind: Found['kind']
  title: string
  year: number | null
  overview: string | null
  poster: string | null
  backdrop: string | null
  genres: string[]
  runtime: number | null
  scores: { source: string; value: number; max: number; votes?: number | null }[]
  cast: CastMember[]
  artist: string | null
  /** What `POST /requests` takes; none for artists (their albums are asked for). */
  request: { kind: 'movie' | 'show' | 'album'; providerId: string } | null
  /** (country, certification) pairs; empty when unknown. */
  ratings: [string, string][]
  /** Artists: their albums and EPs, newest first. */
  albums: Found[]
}

export const yearOf = (date: string | null | undefined) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null)
