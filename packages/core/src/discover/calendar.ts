import type { Schemas } from '@lithium/api-client'
import { addDays, episodeCode, isoDay } from '../wanted'
import { cached, type Found } from './cache'
import { type FreshRelease, freshReleasesAround } from './listenbrainz'
import { genres as tmdbGenres, image, tmdb, hasTmdb, tmdbReady } from './tmdb'
import { parseSchedule, type ScheduleEpisode, scheduleEpisodes } from './tvmaze'

export type CalendarKind = 'movie' | 'show' | 'music' | 'both'

/**
 * A title coming out on a day. Its tile subtitle says what: "S02E01 · Pilot", "In cinemas", an
 * album's artist. Albums also carry their artists' MusicBrainz ids, which "my libraries" goes by.
 */
export type Release = { date: string; title: Found; genres: string[]; network: string | null; popularity: number; artists?: string[] }

const COVERS = 'https://coverartarchive.org'

/** Albums and EPs of ListenBrainz's fresh releases from `from` to `to` (included), each once. */
export function parseMusicReleases(releases: FreshRelease[], from: string, to: string): Release[] {
  const out: Release[] = []
  for (const r of releases) {
    const id = r.release_group_mbid
    const title = r.release_name ?? r.release_group_name
    const date = r.release_date
    if (!id || !title || !date || date < from || date > to || out.some((o) => o.title.providerId === id)) continue
    if (r.release_group_primary_type !== 'Album' && r.release_group_primary_type !== 'EP') continue
    out.push({
      date,
      title: { kind: 'album', ref: `mb-${id}`, providerId: id, title, subtitle: r.artist_credit_name ?? r.artist_name ?? null, poster: r.caa_release_mbid ? `${COVERS}/release/${r.caa_release_mbid}/front-250` : `${COVERS}/release-group/${id}/front-250`, rating: null },
      genres: [],
      network: null,
      popularity: r.listen_count ?? 0,
      artists: r.artist_mbids ?? [],
    })
  }
  return out
}

const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000

/** Albums and EPs out from `from` to `to`: fresh releases take a window around today, as wide as the week reaches. */
async function weekMusic(from: string, to: string): Promise<Release[]> {
  const today = dayNumber(isoDay(new Date()))
  const [before, after] = [today - dayNumber(from), dayNumber(to) - today]
  const found = await freshReleasesAround(Math.max(before, after, 0) + 1, before > 0, after >= 0).catch(() => [])
  return parseMusicReleases(found, from, to)
}

/** A page of a library's items from its server (`null` when it didn't answer). */
export type LibraryPage = (library: { server: string; id: number }, offset: number, limit: number) => Promise<Schemas['Item'][] | null>

/**
 * The MusicBrainz ids of the artists in the person's music libraries, on every server: what
 * "only my libraries" keeps albums by. Read once a session per set of servers; each app reads the pages.
 * shortcut: pages through each music library (500 at a time); a huge one costs a few requests once.
 */
export function libraryArtists(libraries: { server: string; id: number; kind: string }[], pageOf: LibraryPage): Promise<Set<string>> {
  const music = libraries.filter((l) => l.kind === 'music')
  return cached(`artists ${music.map((l) => `${l.server}:${l.id}`).join(' ')}`, async () => {
    const ids = new Set<string>()
    for (const library of music) {
      for (let offset = 0; ; offset += 500) {
        const items = (await pageOf(library, offset, 500).catch(() => null)) ?? []
        for (const item of items) if (item.kind === 'artist' && item.external_ids.musicbrainz) ids.add(item.external_ids.musicbrainz)
        if (items.length < 500) break
      }
    }
    return ids
  })
}

/** Whether a release is "mine": its title is here, or (an album) one of its artists is. */
export const releaseIsMine = (r: Release, here: (title: Found) => boolean, artists: Set<string>) => here(r.title) || !!r.artists?.some((a) => artists.has(a))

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
  await tmdbReady()
  const needsKey = (kind === 'movie' || kind === 'both') && !hasTmdb()
  // shortcut: TVmaze's schedule for the person's region only; a show airing only elsewhere is
  // missed. `/schedule/full` covers every country but weighs several MB.
  const [shows, movies, music] = await Promise.all([
    kind === 'show' || kind === 'both' ? Promise.all(Array.from({ length: 7 }, (_, n) => addDays(start, n)).map(async (day) => parseScheduleDay(day, await scheduleEpisodes(day, region).catch(() => [])))) : [],
    needsKey || (kind !== 'movie' && kind !== 'both') ? [] : weekMovies(start, end, region),
    kind === 'music' || kind === 'both' ? weekMusic(start, end) : [],
  ])
  return { releases: [...movies, ...shows.flat(), ...music], needsKey }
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
    // Movies, shows and albums take turns: their popularity scores (TMDB, TVmaze, ListenBrainz) don't compare.
    const kinds = [ranked('movie'), ranked('show'), ranked('album')]
    const list = Array.from({ length: Math.max(...kinds.map((k) => k.length)) }, (_, i) => kinds.map((k) => k[i])).flat().filter((r): r is Release => !!r)
    return mine ? list : list.slice(0, PER_DAY)
  })
}

/** A `YYYY-MM-DD` day at local midnight. */
export function localDate(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
/** "Monday 7 December", "Mon", "7", "7 Dec": the calendar's day labels, in the device's language. */
export const dayLabel = (day: string) => localDate(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
export const weekday = (day: string) => localDate(day).toLocaleDateString(undefined, { weekday: 'short' })
/** A release's day mark on its tile: Today, Tomorrow, else the short weekday. */
export const dayBadge = (day: string, today: string) => (day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : weekday(day))
export const dayOfMonth = (day: string) => localDate(day).getDate()
export const shortDay = (day: string) => localDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
