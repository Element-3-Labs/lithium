import { addDays, episodeCode } from '@lithium/core'
import type { Found } from './discover/cache'
import { genres as tmdbGenres, image, tmdb, tmdbKey } from './discover/tmdb'
import { parseSchedule, type ScheduleEpisode, scheduleEpisodes } from './discover/tvmaze'

export type CalendarKind = 'movie' | 'show' | 'both'

/** A title coming out on a day. Its tile subtitle says what: "S02E01 · Pilot", "In cinemas". */
export type Release = { date: string; title: Found; genres: string[]; network: string | null; popularity: number }

/** Titles a day lists when everything is shown. */
export const PER_DAY = 40
/** TMDB pages of movies a week reads at most. */
const MOVIE_PAGES = 5

/** One day of TVmaze's schedule: one release per show, its first episode named, most popular first. */
export function parseScheduleDay(date: string, episodes: ScheduleEpisode[]): Release[] {
  const byShow = new Map<string, ScheduleEpisode[]>()
  for (const e of episodes) {
    const show = e.show ?? e._embedded?.show
    if (show) byShow.set(String(show.id), [...(byShow.get(String(show.id)) ?? []), e])
  }
  return parseSchedule(episodes).map(({ show, weight }) => {
    const all = byShow.get(show.providerId) ?? []
    const numbered = all.filter((e) => e.number != null).sort((a, b) => a.season - b.season || a.number! - b.number!)
    const first = numbered[0]
    const raw = all[0]?.show ?? all[0]?._embedded?.show
    const subtitle = first
      ? [`${episodeCode(first.season, first.number)}${first.name ? ` · ${first.name}` : ''}`, numbered.length > 1 ? `+ ${numbered.length - 1} more` : ''].filter(Boolean).join(' ')
      : null
    return { date, title: { ...show, subtitle }, genres: raw?.genres ?? [], network: show.subtitle, popularity: weight }
  })
}

type MovieEntry = { id: number; title?: string; release_date?: string; poster_path?: string | null; vote_average?: number; vote_count?: number; genre_ids?: number[]; popularity?: number }
export type MoviePage = { results?: MovieEntry[]; total_pages?: number }

/** Movies of a TMDB page first released between `from` and `to` (included). */
export function parseMovieReleases(page: MoviePage | null, genreNames: Map<number, string>, from: string, to: string): Release[] {
  return (page?.results ?? []).flatMap((m) => {
    const title = m.title?.trim()
    const date = m.release_date
    if (!title || !date || date < from || date > to) return []
    const found: Found = {
      kind: 'movie',
      ref: `tmdb-${m.id}`,
      providerId: String(m.id),
      title,
      // shortcut: TMDB lists give only the first (usually cinema) release; digital and disc dates
      // need one `/movie/{id}/release_dates` call per movie.
      subtitle: 'In cinemas',
      poster: image(m.poster_path),
      rating: m.vote_count ? (m.vote_average ?? null) : null,
    }
    return [{ date, title: found, genres: (m.genre_ids ?? []).flatMap((g) => genreNames.get(g) ?? []), network: null, popularity: m.popularity ?? 0 }]
  })
}

/** Movies first released in the week, most popular first. */
async function weekMovies(from: string, to: string, region: string): Promise<Release[]> {
  const names = new Map((await tmdbGenres('movie').catch(() => [])).map((g) => [g.id, g.name]))
  const query = { region, include_adult: 'false', sort_by: 'popularity.desc', 'primary_release_date.gte': from, 'primary_release_date.lte': to }
  const out: Release[] = []
  // shortcut: at most 5 pages (about 100 movies); a rare library match past them is missed.
  for (let page = 1; page <= MOVIE_PAGES; page++) {
    const found = await tmdb<MoviePage>('/discover/movie', page > 1 ? { ...query, page: String(page) } : query).catch(() => null)
    out.push(...parseMovieReleases(found, names, from, to).filter((r) => !out.some((o) => o.title.ref === r.title.ref)))
    if (!found || page >= (found.total_pages ?? 1)) break
  }
  return out
}

/**
 * The releases of the 7 days from `start`. Shows come from TVmaze (TV in `region`, and streaming),
 * movies from TMDB when this build has a key (`needsKey` otherwise). A provider that fails gives none.
 */
export async function weekReleases(start: string, kind: CalendarKind, region: string): Promise<{ releases: Release[]; needsKey: boolean }> {
  const end = addDays(start, 6)
  const needsKey = kind !== 'show' && !tmdbKey()
  // shortcut: TVmaze's schedule for the person's region only; a show airing only elsewhere is
  // missed. `/schedule/full` covers every country but weighs several MB.
  const [shows, movies] = await Promise.all([
    kind === 'movie' ? [] : Promise.all(Array.from({ length: 7 }, (_, n) => addDays(start, n)).map(async (day) => parseScheduleDay(day, await scheduleEpisodes(day, region).catch(() => [])))),
    needsKey || kind === 'show' ? [] : weekMovies(start, end, region),
  ])
  return { releases: [...movies, ...shows.flat()], needsKey }
}

export type CalendarFilter = { here: (r: Release) => boolean; mine: boolean; genre: string; network: string }

/**
 * What a week shows: the titles here (or everything, at most `PER_DAY` a day, most popular first),
 * of the genre and network chosen. On a day, movies and shows take turns, each most popular first.
 */
export function filterReleases(releases: Release[], { here, mine, genre, network }: CalendarFilter): Release[] {
  const kept = releases.filter((r) => (!mine || here(r)) && (!genre || r.genres.includes(genre)) && (!network || r.network === network))
  const days = [...new Set(kept.map((r) => r.date))].sort()
  return days.flatMap((day) => {
    const ranked = (kind: string) => kept.filter((r) => r.date === day && r.title.kind === kind).sort((a, b) => b.popularity - a.popularity)
    // Movies and shows take turns: their popularity scores (TMDB, TVmaze) don't compare.
    const [movies, shows] = [ranked('movie'), ranked('show')]
    const list = Array.from({ length: Math.max(movies.length, shows.length) }, (_, i) => [movies[i], shows[i]]).flat().filter((r): r is Release => !!r)
    return mine ? list : list.slice(0, PER_DAY)
  })
}
