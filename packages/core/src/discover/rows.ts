import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '../api'
import { isoDay } from '../wanted'
import type { Found } from './cache'
import { freshReleases, similarArtists, topArtists, trendingAlbums } from './listenbrainz'
import { findShow, locale, type Page, parseList, tmdb, hasTmdb, tmdbReady, toFound, usCertification } from './tmdb'
import { schedule } from './tvmaze'

export type DiscoverKind = 'movie' | 'show' | 'music'
export type DiscoverRow = { id: string; title: string; items: Found[]; /** Leaves out what's here. */ forYou?: boolean }

/** Titles the person watched lately, from their servers: what "For you" starts from. */
export type Seeds = {
  movies: { tmdb: string; title: string }[]
  shows: { tvdb: string | null; imdb: string | null; title: string }[]
  /** The artist they play most, by MusicBrainz id. */
  artist: { mbid: string; name: string } | null
}

/** The seeds in what the person watched lately (`watchedOn`), most recent first. */
export function seedsOf(watched: Schemas['Item'][]): Seeds {
  const items = [...watched].sort((a, b) => (b.last_played_at ?? '').localeCompare(a.last_played_at ?? ''))
  const movies: Seeds['movies'] = []
  const shows: Seeds['shows'] = []
  for (const item of items) {
    const ids = item.external_ids
    if (item.kind === 'movie' && ids.tmdb && !movies.some((m) => m.tmdb === ids.tmdb)) movies.push({ tmdb: ids.tmdb, title: item.title })
    if (item.kind === 'show' && (ids.thetvdb || ids.imdb) && !shows.some((s) => s.title === item.title))
      shows.push({ tvdb: ids.thetvdb ?? null, imdb: ids.imdb ?? null, title: item.title })
  }
  // shortcut: servers don't say which artist a person plays most, so music has no "For you" row;
  // an endpoint for the person's top artists would give it its seed.
  return { movies, shows, artist: null }
}

/** What the person watched lately on a server, finished or not: the latest plays of its movie and show libraries. */
export async function watchedOn(api: ApiClient): Promise<Schemas['Item'][]> {
  const libraries = (await unwrap(api.GET('/api/v1/libraries'))).filter((l) => l.kind === 'movies' || l.kind === 'shows')
  const lists = await Promise.all(
    libraries.map((l) => unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: l.id }, query: { sort: 'played', limit: 10 } } })).then((page) => page.items)),
  )
  return lists.flat().filter((i) => i.last_played_at)
}

type Options = { genre?: number; maxAge: number | null; seeds: Seeds; today?: Date; /** Only titles rated at least this, out of 10. */ minRating?: number }

/** The minimum ratings Discover offers, out of 10. */
export const MIN_RATINGS = [6, 7, 8] as const
/** A saved minimum rating, when it's one Discover offers. */
export const parseMinRating = (saved: string | null | undefined): number | undefined => (MIN_RATINGS as readonly number[]).find((r) => String(r) === saved)
/** Votes a title needs before its rating counts for the minimum: a few 10s don't make a film. */
const MIN_VOTES = '100'
/** A TMDB list a row shows. */
export type TmdbSpec = { id: string; title: string; path: string; query: Record<string, string> }

const day = (from: Date, days: number) => isoDay(new Date(from.getTime() + days * 86_400_000))
/** Days of TVmaze schedule behind the no-key show rows. */
const AIRING_DAYS = 3

/**
 * The TMDB lists of a kind. With a genre, a minimum rating or a kids profile every row comes from
 * `/discover`, which can filter by genre, rating and certification; trending and the fixed lists can't.
 */
export function tmdbSpecs(kind: 'movie' | 'tv', genre: number | undefined, maxAge: number | null, today: Date, region: string, minRating?: number): TmdbSpec[] {
  const spec = (id: string, title: string, path: string, query: Record<string, string> = {}): TmdbSpec => ({ id, title, path, query })
  const [from, to] = kind === 'movie' ? ['primary_release_date.gte', 'primary_release_date.lte'] : ['first_air_date.gte', 'first_air_date.lte']
  const recent = { [from]: day(today, -60), [to]: day(today, 0), sort_by: 'popularity.desc' }
  if (genre === undefined && maxAge === null && minRating === undefined) {
    return kind === 'movie'
      ? [
          spec('trending', 'Trending this week', '/trending/movie/week'),
          spec('popular', 'Popular', '/movie/popular', { region }),
          spec('top-rated', 'Best rated', '/movie/top_rated'),
          spec('now-playing', 'In cinemas now', '/movie/now_playing', { region }),
          spec('upcoming', 'Coming soon', '/movie/upcoming', { region }),
        ]
      : [
          spec('trending', 'Trending this week', '/trending/tv/week'),
          spec('popular', 'Popular', '/tv/popular'),
          spec('top-rated', 'Best rated', '/tv/top_rated'),
          spec('on-the-air', 'Airing this week', '/tv/on_the_air'),
          spec('new', 'New shows', '/discover/tv', recent),
        ]
  }
  const base: Record<string, string> = { include_adult: 'false' }
  if (genre !== undefined) base.with_genres = String(genre)
  if (maxAge !== null) Object.assign(base, { certification_country: 'US', 'certification.lte': usCertification(kind, maxAge) })
  if (minRating !== undefined) Object.assign(base, { 'vote_average.gte': String(minRating), 'vote_count.gte': MIN_VOTES })
  const path = `/discover/${kind}`
  const rows = [
    spec('popular', 'Popular', path, { ...base, sort_by: 'popularity.desc' }),
    spec('top-rated', 'Best rated', path, { ...base, sort_by: 'vote_average.desc', 'vote_count.gte': '300' }),
    spec('new', kind === 'movie' ? 'New releases' : 'New shows', path, { ...base, ...recent }),
  ]
  if (kind === 'movie') rows.push(spec('upcoming', 'Coming soon', path, { ...base, [from]: day(today, 1), sort_by: 'popularity.desc' }))
  return rows
}

/** One page of a row: its titles, and whether the provider has more pages. */
export type RowPage = { items: Found[]; more: boolean }
/** A row and how to load its pages (only TMDB rows have more than one). */
type Source = { id: string; title: string; forYou: boolean; load: (page: number) => Promise<RowPage> }

/** At most this many pages of a TMDB list on a "Show all" page. */
const MAX_PAGES = 10

const tmdbRow = (kind: 'movie' | 'tv', path: string, query: Record<string, string>, maxAge: number | null) => async (page: number): Promise<RowPage> => {
  const found = await tmdb<Page>(path, page > 1 ? { ...query, page: String(page) } : query)
  const items = (await Promise.all(parseList(found).map((l) => toFound(kind, l, maxAge)))).filter((f): f is Found => !!f)
  return { items, more: page < Math.min(found?.total_pages ?? 1, MAX_PAGES) }
}
/** A row whose provider gives its whole list at once. */
const whole = (items: () => Promise<Found[]>) => async (page: number): Promise<RowPage> => ({ items: page === 1 ? await items() : [], more: false })

/** TVmaze's schedule of the next days: other episodes, or season premieres. */
export async function airingRows(today: Date, region: string): Promise<DiscoverRow[]> {
  const days = await Promise.all(Array.from({ length: AIRING_DAYS }, (_, n) => schedule(day(today, n), region)))
  const pick = (premieres: boolean) => {
    const out: Found[] = []
    for (const a of days.flat()) if (a.premiere === premieres && !out.some((f) => f.ref === a.show.ref) && out.length < 20) out.push(a.show)
    return out
  }
  return [
    { id: 'airing', title: 'Airing now', items: pick(false) },
    { id: 'premieres', title: 'Season premieres', items: pick(true) },
  ]
}

/** The rows of a kind and how to load them. Without Lithium's TMDB key, movies have none and shows come from TVmaze. */
function sources(kind: DiscoverKind, { genre, maxAge, seeds, today = new Date(), minRating }: Options): Source[] {
  const { region } = locale()
  const out: Source[] = []
  // Rows TMDB can't filter (recommendations, TVmaze's) keep only the titles rated enough; music has no ratings.
  const rated = (load: Source['load']): Source['load'] =>
    minRating === undefined || kind === 'music' ? load : async (page) => {
      const found = await load(page)
      return { ...found, items: found.items.filter((f) => f.rating != null && f.rating >= minRating) }
    }
  const add = (id: string, title: string, load: Source['load'], forYou = false) => out.push({ id, title, forYou, load: rated(load) })
  if (kind === 'music') {
    const artist = seeds.artist
    if (artist) add('for-you', `Because you listen to ${artist.name}`, whole(() => similarArtists(artist.mbid)), true)
    add('albums', 'Trending albums', whole(trendingAlbums))
    add('artists', 'Top artists', whole(topArtists))
    add('fresh', 'Fresh releases', whole(freshReleases))
  } else if (!hasTmdb()) {
    // TVmaze has no ratings: nothing for kids profiles.
    if (kind === 'show' && maxAge === null) {
      for (const [n, [id, title]] of [['airing', 'Airing now'], ['premieres', 'Season premieres']].entries())
        add(id!, title!, whole(async () => (await airingRows(today, region))[n]!.items))
    }
  } else {
    const tmdbKind = kind === 'movie' ? 'movie' : 'tv'
    if (genre === undefined) {
      for (const m of kind === 'movie' ? seeds.movies.slice(0, 3) : []) {
        add(`for-you-${m.tmdb}`, `Because you watched ${m.title}`, tmdbRow('movie', `/movie/${m.tmdb}/recommendations`, {}, maxAge), true)
      }
      for (const s of kind === 'show' ? seeds.shows.slice(0, 3) : []) {
        const load = async (page: number) => {
          const id = await findShow(s.tvdb, s.imdb)
          return id ? tmdbRow('tv', `/tv/${id}/recommendations`, {}, maxAge)(page) : { items: [], more: false }
        }
        add(`for-you-${s.tvdb ?? s.imdb}`, `Because you watched ${s.title}`, load, true)
      }
    }
    for (const spec of tmdbSpecs(tmdbKind, genre, maxAge, today, region, minRating)) add(spec.id, spec.title, tmdbRow(tmdbKind, spec.path, spec.query, maxAge))
  }
  return out
}

/**
 * The rows of a kind, built from the providers. A row whose provider fails is left out; the others
 * stay. Without Lithium's TMDB key, movies have no rows and shows come from TVmaze.
 */
export async function discoverRows(kind: DiscoverKind, options: Options): Promise<{ rows: DiscoverRow[]; needsKey: boolean }> {
  await tmdbReady()
  const needsKey = kind !== 'music' && !hasTmdb()
  const settled = await Promise.allSettled(sources(kind, options).map(async (s) => ({ id: s.id, title: s.title, forYou: s.forYou, items: (await s.load(1)).items })))
  const rows = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : [])).filter((r) => r.items.length)
  // "Because you watched…" comes last, after what's trending, best rated and new.
  return { rows: [...rows.filter((r) => !r.forYou), ...rows.filter((r) => r.forYou)], needsKey }
}

/** One page of a row, for its "Show all" page; `null` when the row doesn't exist. */
export async function rowPage(kind: DiscoverKind, id: string, page: number, options: Options): Promise<(RowPage & { title: string; forYou: boolean }) | null> {
  await tmdbReady()
  const source = sources(kind, options).find((s) => s.id === id)
  return source ? { title: source.title, forYou: source.forYou, ...(await source.load(page)) } : null
}
