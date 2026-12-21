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

/** A provider that says nothing for this long counts as unreachable. */
const PATIENCE = 15_000

/** JSON of a GET; `null` on 404. */
export async function getJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  // Not AbortSignal.timeout: not every React Native has it.
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), PATIENCE)
  try {
    const response = await fetch(url, { ...init, signal: stop.signal })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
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
  /** A wide image (TMDB lists), shown behind the page while the tile is hovered. */
  backdrop?: string | null
  /** Out of 10. */
  rating: number | null
  /** Its year, when the provider gives one (search's year filter). */
  year?: number | null
  /** Other provider ids, to find it on servers that matched it elsewhere (TVmaze shows), and a TMDB show's own id. */
  ids?: { thetvdb?: string; imdb?: string; tmdb?: string }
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
  /** Movies and shows: the IMDb id, to ask a server for its OMDb scores. */
  imdb?: string | null
  cast: CastMember[]
  artist: string | null
  /** What `POST /requests` takes: an artist asked for is followed for their albums. */
  request: { kind: 'movie' | 'show' | 'album' | 'artist'; providerId: string } | null
  /** (country, certification) pairs; empty when unknown. */
  ratings: [string, string][]
  /** Artists: their albums and EPs, newest first. */
  albums: Found[]
  /** A YouTube video key: the movie's or show's trailer. */
  trailer: string | null
  /** Albums: their tracks, with a preview when one was found. */
  tracks: Track[]
  /** Shows: their seasons and episodes, and what airs next. */
  seasons: Season[]
  next: NextAiring | null
}

/** An album's track; `preview` is a 30-second audio URL. */
export type Track = { n: number; title: string; length: number | null; preview: string | null }
export type Episode = { season: number; number: number | null; title: string; airdate: string | null }
export type Season = { number: number; premiere: string | null; episodes: Episode[] }
/** A show's next episode, and the next season when it isn't the one that episode starts. */
export type NextAiring = { episode: Episode | null; season: { number: number; premiere: string | null } | null }

/** What a detail has nothing of, for the kinds that don't use it. */
export const none = { trailer: null, tracks: [], seasons: [], next: null } satisfies Partial<Detail>

export const yearOf = (date: string | null | undefined) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null)
