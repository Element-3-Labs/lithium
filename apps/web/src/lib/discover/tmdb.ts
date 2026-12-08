import { cached, type CastMember, type Detail, type Found, getJson, none, yearOf } from './cache'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { contentLanguage } from '../language'
import { api, servers } from '../servers'
import { createStore } from '../store'

const API = 'https://api.themoviedb.org/3'
const IMAGES = 'https://image.tmdb.org/t/p/original'

/** Lithium's TMDB key, when built into the app. */
const builtIn: string | undefined = import.meta.env.VITE_TMDB_KEY || undefined

/** Without a built-in key, the signed-in server that reads TMDB with its own (Settings → Posters and info). */
export const tmdbServer = createStore<string | null>(null)
let checked: { servers: string; done: Promise<boolean> } | null = null

/** Whether Discover can read TMDB: the built-in key, else a server's. Asks the servers once per sign-in. */
export function tmdbReady(): Promise<boolean> {
  if (builtIn) return Promise.resolve(true)
  const signedIn = servers.get().filter((s) => s.user).map((s) => s.key)
  const key = signedIn.join(' ')
  if (checked?.servers !== key) {
    const done = (async () => {
      for (const server of signedIn) {
        const status = await unwrap(api(server).GET('/api/v1/tmdb/status')).catch(() => null)
        if (status?.available) {
          tmdbServer.set(server)
          return true
        }
      }
      tmdbServer.set(null)
      return false
    })()
    checked = { servers: key, done }
  }
  return checked.done
}

/** Whether Discover can read TMDB now (after `tmdbReady()`). */
export const hasTmdb = (): boolean => !!builtIn || !!tmdbServer.get()

/** `hasTmdb()` for components: it updates once the servers answered. */
export function useTmdb(): boolean {
  const server = tmdbServer.use()
  useEffect(() => void tmdbReady(), [])
  return !!builtIn || !!server
}

/** The person's content language (`fr-FR`) and its region (`FR`, else `US`). */
export function locale(language = contentLanguage()) {
  const region = language.split('-')[1]?.toUpperCase()
  return { language, region: region?.length === 2 ? region : 'US' }
}

/** A TMDB GET; v3 keys go as `api_key`, v4 read tokens as bearer. */
export function tmdb<T>(path: string, query: Record<string, string> = {}): Promise<T | null> {
  const params = { language: locale().language, ...query }
  return cached(`tmdb ${path}?${new URLSearchParams(query)}`, async () => {
    const key = builtIn
    if (key) {
      const search = new URLSearchParams(params)
      if (key.length <= 40) search.set('api_key', key)
      return getJson<T>(`${API}${path}?${search}`, key.length > 40 ? { headers: { Authorization: `Bearer ${key}` } } : undefined)
    }
    // Through the server, with its key.
    const server = (await tmdbReady()) ? tmdbServer.get() : null
    if (!server) throw new Error('no TMDB key')
    // TMDB's own parameters ride along with `path`.
    const { data, response } = await api(server).GET('/api/v1/tmdb', { params: { query: { path, ...params } } })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`TMDB answered ${response.status}`)
    return data as T
  })
}

export const image = (path: string | null | undefined) => (path ? `${IMAGES}${path}` : null)

type Entry = {
  id: number
  title?: string
  name?: string
  release_date?: string
  first_air_date?: string
  poster_path?: string | null
  backdrop_path?: string | null
  vote_average?: number
  vote_count?: number
}

/** A TMDB list page. */
export type Page = { results?: Entry[]; total_pages?: number }

/** One TMDB list entry; `kind` is TMDB's (`movie` or `tv`). */
export type Listed = { id: number; title: string; year: number | null; poster: string | null; backdrop?: string | null; rating: number | null }

/** The entries of a TMDB list page (trending, popular, discover, recommendations…). */
export function parseList(page: Page | null): Listed[] {
  return (page?.results ?? []).flatMap((e) => {
    const title = (e.title ?? e.name ?? '').trim()
    if (!title) return []
    return [{ id: e.id, title, year: yearOf(e.release_date || e.first_air_date), poster: image(e.poster_path), backdrop: image(e.backdrop_path), rating: e.vote_count ? (e.vote_average ?? null) : null }]
  })
}

/** Minimum age for a certification, or `null` when unknown or unrated (same table as the server's `ratings.rs`). */
export function minAge(rating: string): number | null {
  const r = rating.trim().toUpperCase()
  const known: Record<string, number | null> = {
    '': null, NR: null, UNRATED: null, 'NOT RATED': null,
    G: 0, 'TV-Y': 0, 'TV-G': 0, U: 0, UC: 0, TP: 0, 'TOUS PUBLICS': 0, AL: 0, L: 0, ALL: 0, E: 0,
    'TV-Y7': 7, 'TV-Y7-FV': 7, PG: 8, 'TV-PG': 8, '12A': 12, 'PG-13': 13, 'TV-14': 14, R: 17, 'TV-MA': 17, 'NC-17': 18, R18: 18, X: 18,
  }
  if (r in known) return known[r]!
  const digits = r.replace(/\D/g, '')
  const age = digits ? Number(digits) : NaN
  return age >= 0 && age <= 21 ? age : null
}

/** The age a title is for: the region's rating first, then the US, then any known one. */
export function ageOf(ratings: [string, string][], region: string): number | null {
  for (const only of [region, 'US', null]) {
    for (const [country, rating] of ratings) {
      if (only && country.toUpperCase() !== only) continue
      const age = minAge(rating)
      if (age !== null) return age
    }
  }
  return null
}

/** The US certification at most `maxAge` may watch, for TMDB's `certification.lte`. */
export function usCertification(kind: 'movie' | 'tv', maxAge: number): string {
  if (kind === 'movie') return maxAge < 8 ? 'G' : maxAge < 13 ? 'PG' : maxAge < 17 ? 'PG-13' : maxAge < 18 ? 'R' : 'NC-17'
  return maxAge < 8 ? 'TV-G' : maxAge < 14 ? 'TV-PG' : maxAge < 17 ? 'TV-14' : 'TV-MA'
}

type Releases = { results?: { iso_3166_1: string; release_dates?: { certification?: string }[] }[] }
type ContentRatings = { results?: { iso_3166_1: string; rating?: string }[] }

export const movieRatings = (r: Releases | null | undefined): [string, string][] =>
  (r?.results ?? []).flatMap((c) => (c.release_dates ?? []).filter((d) => d.certification?.trim()).map((d): [string, string] => [c.iso_3166_1, d.certification!]))
export const tvRatings = (r: ContentRatings | null | undefined): [string, string][] =>
  (r?.results ?? []).filter((c) => c.rating?.trim()).map((c): [string, string] => [c.iso_3166_1, c.rating!])

/** The age a TMDB title is for (one call per title, cached). */
export async function titleAge(kind: 'movie' | 'tv', id: number): Promise<number | null> {
  const ratings =
    kind === 'movie' ? movieRatings(await tmdb<Releases>(`/movie/${id}/release_dates`)) : tvRatings(await tmdb<ContentRatings>(`/tv/${id}/content_ratings`))
  return ageOf(ratings, locale().region)
}

/** TheTVDB id of a TMDB show: local shows are matched by it. */
export async function tvdbOf(id: number): Promise<string | null> {
  const ids = await tmdb<{ tvdb_id?: number | null }>(`/tv/${id}/external_ids`)
  return ids?.tvdb_id ? String(ids.tvdb_id) : null
}

/** The TMDB id of a show known by its TheTVDB or IMDb id. */
export async function findShow(tvdb?: string | null, imdb?: string | null): Promise<number | null> {
  for (const [id, source] of [
    [tvdb, 'tvdb_id'],
    [imdb, 'imdb_id'],
  ] as const) {
    if (!id) continue
    const found = await tmdb<{ tv_results?: { id: number }[] }>(`/find/${id}`, { external_source: source })
    if (found?.tv_results?.[0]) return found.tv_results[0].id
  }
  return null
}

/** TMDB's genres of movies or shows. */
export async function genres(kind: 'movie' | 'tv'): Promise<{ id: number; name: string }[]> {
  return (await tmdb<{ genres?: { id: number; name: string }[] }>(`/genre/${kind}/list`))?.genres ?? []
}

/** A list entry as a tile, or `null` when it's left out: above a kid's age or unrated, or a show
 * without a TheTVDB id (it couldn't be matched with local shows). */
export async function toFound(kind: 'movie' | 'tv', listed: Listed, maxAge: number | null): Promise<Found | null> {
  if (maxAge !== null) {
    // shortcut: one certification call per title (cached); TMDB's own filter lets unrated titles
    // through. A list endpoint that returned certifications would avoid it.
    const age = await titleAge(kind, listed.id).catch(() => null)
    if (age === null || age > maxAge) return null
  }
  const base = { title: listed.title, subtitle: listed.year ? String(listed.year) : null, poster: listed.poster, backdrop: listed.backdrop ?? null, rating: listed.rating }
  if (kind === 'movie') return { kind: 'movie', ref: `tmdb-${listed.id}`, providerId: String(listed.id), ...base }
  const tvdb = await tvdbOf(listed.id).catch(() => null)
  return tvdb ? { kind: 'show', ref: `thetvdb-${tvdb}`, providerId: tvdb, ...base } : null
}

type Credits = { cast?: { name: string; character?: string; profile_path?: string | null; roles?: { character?: string }[] }[] }

export function castOf(credits: Credits | undefined): CastMember[] {
  return (credits?.cast ?? []).slice(0, 15).map((c) => ({
    name: c.name,
    character: c.character || c.roles?.find((r) => r.character)?.character || '',
    photo: c.profile_path ? image(c.profile_path)!.replace('/original', '/w185') : null,
  }))
}

type Movie = {
  id: number
  title: string
  release_date?: string
  overview?: string
  poster_path?: string | null
  backdrop_path?: string | null
  genres?: { name: string }[]
  runtime?: number | null
  vote_average?: number
  vote_count?: number
  imdb_id?: string | null
  credits?: Credits
  release_dates?: Releases
  videos?: Videos
}

type Videos = { results?: { key: string; site: string; type: string; official?: boolean }[] }

/** The YouTube key of a title's trailer: an official one first. */
export function trailerOf(videos: Videos | null | undefined): string | null {
  const trailers = (videos?.results ?? []).filter((v) => v.site === 'YouTube' && v.type === 'Trailer')
  return (trailers.find((v) => v.official) ?? trailers[0])?.key ?? null
}

/** A movie's details; `null` when TMDB doesn't know it. */
export function parseMovie(m: Movie | null): Detail | null {
  if (!m) return null
  return {
    kind: 'movie',
    title: m.title,
    year: yearOf(m.release_date),
    overview: m.overview || null,
    poster: image(m.poster_path),
    backdrop: image(m.backdrop_path),
    genres: (m.genres ?? []).map((g) => g.name),
    runtime: m.runtime || null,
    scores: m.vote_count ? [{ source: 'tmdb', value: Math.round((m.vote_average ?? 0) * 10) / 10, max: 10, votes: m.vote_count }] : [],
    imdb: m.imdb_id || null,
    cast: castOf(m.credits),
    artist: null,
    request: { kind: 'movie', providerId: String(m.id) },
    ratings: movieRatings(m.release_dates),
    albums: [],
    ...none,
    trailer: trailerOf(m.videos),
  }
}

export const movie = async (id: string) => parseMovie(await tmdb<Movie>(`/movie/${id}`, { append_to_response: 'credits,release_dates,videos' }))

type Tv = {
  backdrop_path?: string | null
  vote_average?: number
  vote_count?: number
  aggregate_credits?: Credits
  content_ratings?: ContentRatings
  videos?: Videos
}

/** What TMDB adds to a show from TVmaze: backdrop, score, cast and ratings. */
export async function showExtras(tvdb?: string | null, imdb?: string | null): Promise<Partial<Detail> | null> {
  const id = await findShow(tvdb, imdb)
  const tv = id ? await tmdb<Tv>(`/tv/${id}`, { append_to_response: 'aggregate_credits,content_ratings,videos' }) : null
  if (!tv) return null
  return {
    backdrop: image(tv.backdrop_path),
    scores: tv.vote_count ? [{ source: 'tmdb', value: Math.round((tv.vote_average ?? 0) * 10) / 10, max: 10, votes: tv.vote_count }] : [],
    cast: castOf(tv.aggregate_credits),
    ratings: tvRatings(tv.content_ratings),
    trailer: trailerOf(tv.videos),
  }
}
