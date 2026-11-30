import { isoDay } from '@lithium/core'
import type { Found } from './cache'
import { freshReleases, similarArtists, topArtists, trendingAlbums } from './listenbrainz'
import { findShow, locale, parseList, tmdb, tmdbKey, toFound, usCertification } from './tmdb'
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

type Options = { genre?: number; maxAge: number | null; seeds: Seeds; today?: Date }
/** A TMDB list a row shows. */
export type TmdbSpec = { id: string; title: string; path: string; query: Record<string, string> }

const day = (from: Date, days: number) => isoDay(new Date(from.getTime() + days * 86_400_000))
/** Days of TVmaze schedule behind the no-key show rows. */
const AIRING_DAYS = 3

/**
 * The TMDB lists of a kind. With a genre or a kids profile every row comes from `/discover`, which
 * can filter by genre and certification; trending and the fixed lists can't.
 */
export function tmdbSpecs(kind: 'movie' | 'tv', genre: number | undefined, maxAge: number | null, today: Date, region: string): TmdbSpec[] {
  const spec = (id: string, title: string, path: string, query: Record<string, string> = {}): TmdbSpec => ({ id, title, path, query })
  const [from, to] = kind === 'movie' ? ['primary_release_date.gte', 'primary_release_date.lte'] : ['first_air_date.gte', 'first_air_date.lte']
  const recent = { [from]: day(today, -60), [to]: day(today, 0), sort_by: 'popularity.desc' }
  if (genre === undefined && maxAge === null) {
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
  const path = `/discover/${kind}`
  const rows = [
    spec('popular', 'Popular', path, { ...base, sort_by: 'popularity.desc' }),
    spec('top-rated', 'Best rated', path, { ...base, sort_by: 'vote_average.desc', 'vote_count.gte': '300' }),
    spec('new', kind === 'movie' ? 'New releases' : 'New shows', path, { ...base, ...recent }),
  ]
  if (kind === 'movie') rows.push(spec('upcoming', 'Coming soon', path, { ...base, [from]: day(today, 1), sort_by: 'popularity.desc' }))
  return rows
}

async function tmdbRow(kind: 'movie' | 'tv', path: string, query: Record<string, string>, maxAge: number | null): Promise<Found[]> {
  const listed = parseList(await tmdb(path, query))
  return (await Promise.all(listed.map((l) => toFound(kind, l, maxAge)))).filter((f): f is Found => !!f)
}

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

/**
 * The rows of a kind, built from the providers. A row whose provider fails is left out; the others
 * stay. Without Lithium's TMDB key, movies have no rows and shows come from TVmaze.
 */
export async function discoverRows(kind: DiscoverKind, { genre, maxAge, seeds, today = new Date() }: Options): Promise<{ rows: DiscoverRow[]; needsKey: boolean }> {
  const { region } = locale()
  const needsKey = kind !== 'music' && !tmdbKey()
  const loads: Promise<DiscoverRow[]>[] = []
  const row = (id: string, title: string, items: Promise<Found[]>, forYou = false) => loads.push(items.then((items) => [{ id, title, items, forYou }]))
  if (kind === 'music') {
    if (seeds.artist) row('for-you', `Because you listen to ${seeds.artist.name}`, similarArtists(seeds.artist.mbid), true)
    row('albums', 'Trending albums', trendingAlbums())
    row('artists', 'Top artists', topArtists())
    row('fresh', 'Fresh releases', freshReleases())
  } else if (needsKey) {
    // TVmaze has no ratings: nothing for kids profiles.
    if (kind === 'show' && maxAge === null) loads.push(airingRows(today, region))
  } else {
    const tmdbKind = kind === 'movie' ? 'movie' : 'tv'
    if (genre === undefined) {
      for (const m of kind === 'movie' ? seeds.movies.slice(0, 3) : []) {
        row(`for-you-${m.tmdb}`, `Because you watched ${m.title}`, tmdbRow('movie', `/movie/${m.tmdb}/recommendations`, {}, maxAge), true)
      }
      for (const s of kind === 'show' ? seeds.shows.slice(0, 3) : []) {
        const items = findShow(s.tvdb, s.imdb).then((id) => (id ? tmdbRow('tv', `/tv/${id}/recommendations`, {}, maxAge) : []))
        row(`for-you-${s.tvdb ?? s.imdb}`, `Because you watched ${s.title}`, items, true)
      }
    }
    for (const spec of tmdbSpecs(tmdbKind, genre, maxAge, today, region)) row(spec.id, spec.title, tmdbRow(tmdbKind, spec.path, spec.query, maxAge))
  }
  const settled = await Promise.allSettled(loads)
  const rows = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : [])).filter((r) => r.items.length)
  return { rows, needsKey }
}
