import { isoDay } from '@lithium/core'
import { cached, type Detail, type Episode as Aired, type Found, getJson, type NextAiring, none, type Season, yearOf } from './cache'

const API = 'https://api.tvmaze.com'
const tvmaze = <T>(path: string) => cached(`tvmaze ${path}`, () => getJson<T>(`${API}${path}`))

type Show = {
  id: number
  name: string
  premiered?: string | null
  summary?: string | null
  genres?: string[]
  image?: { original?: string | null } | null
  network?: { name: string } | null
  webChannel?: { name: string } | null
  weight?: number
  rating?: { average?: number | null }
  averageRuntime?: number | null
  status?: string
  externals?: { thetvdb?: number | null; imdb?: string | null }
  _embedded?: {
    cast?: { person: { name: string; image?: { original?: string | null } | null }; character?: { name: string } | null }[]
    seasons?: { number: number; premiereDate?: string | null }[]
    episodes?: Episode[]
    nextepisode?: Episode | null
  }
}
export type ScheduleEpisode = Episode
type Episode = { season: number; number: number | null; name?: string; airdate?: string | null; show?: Show; _embedded?: { show: Show } }

const aired = (e: Episode): Aired => ({ season: e.season, number: e.number, title: e.name ?? '', airdate: e.airdate || null })

/** A show's seasons with their episodes (specials, without a number, left out). */
export function parseSeasons(s: Show): Season[] {
  const episodes = (s._embedded?.episodes ?? []).filter((e) => e.number != null).map(aired)
  return (s._embedded?.seasons ?? []).map((season) => ({
    number: season.number,
    premiere: season.premiereDate || null,
    episodes: episodes.filter((e) => e.season === season.number),
  }))
}

/**
 * What airs next: the next episode, and the next season when it's another one than that episode's
 * (a season with a later premiere, or announced without a date). `null` for an ended show or
 * when nothing is known.
 */
export function nextAiring(s: Show, today: string): NextAiring | null {
  if (s.status === 'Ended') return null
  const next = s._embedded?.nextepisode
  const episode = next ? aired(next) : null
  const coming = (s._embedded?.seasons ?? []).find((x) => x.number > 0 && (!x.premiereDate || x.premiereDate > today) && x.number !== episode?.season)
  const season = coming ? { number: coming.number, premiere: coming.premiereDate || null } : null
  return episode || season ? { episode, season } : null
}

/** A show airing, and whether this is a season's first episode. */
export type Airing = { show: Found; premiere: boolean; weight: number }

/** TheTVDB and IMDb ids of a show, when TVmaze knows them. */
const externalIds = (s: Show) => ({
  ...(s.externals?.thetvdb && { thetvdb: String(s.externals.thetvdb) }),
  ...(s.externals?.imdb && { imdb: s.externals.imdb }),
})

const text = (html: string | null | undefined) => html?.replace(/<[^>]+>/g, '').trim() || null

/** One day of TV (in `country`) and streaming: one entry per show, most popular first. */
export function parseSchedule(episodes: Episode[]): Airing[] {
  const out: Airing[] = []
  for (const e of episodes) {
    const show = e.show ?? e._embedded?.show
    if (!show) continue
    const premiere = e.number === 1
    const same = out.find((a) => a.show.providerId === String(show.id))
    if (same) {
      same.premiere ||= premiere
      continue
    }
    out.push({
      premiere,
      weight: show.weight ?? 0,
      show: {
        kind: 'show',
        ref: `tvmaze-${show.id}`,
        providerId: String(show.id),
        title: show.name,
        subtitle: (show.network ?? show.webChannel)?.name ?? null,
        poster: show.image?.original ?? null,
        rating: show.rating?.average ?? null,
        ids: externalIds(show),
      },
    })
  }
  return out.sort((a, b) => b.weight - a.weight)
}

/** Episodes airing on `date` (YYYY-MM-DD): TV in `country`, and streaming. */
export async function scheduleEpisodes(date: string, country: string): Promise<Episode[]> {
  const [tv, web] = await Promise.all([tvmaze<Episode[]>(`/schedule?country=${country}&date=${date}`), tvmaze<Episode[]>(`/schedule/web?date=${date}`)])
  return [...(tv ?? []), ...(web ?? [])]
}

/** Shows airing on `date` (YYYY-MM-DD). */
export async function schedule(date: string, country: string): Promise<Airing[]> {
  return parseSchedule(await scheduleEpisodes(date, country))
}

/** The TVmaze id of a show known by its TheTVDB (`thetvdb`) or IMDb (`imdb`) id. */
export async function lookup(source: 'thetvdb' | 'imdb', id: string): Promise<string | null> {
  const show = await tvmaze<{ id: number }>(`/lookup/shows?${source}=${encodeURIComponent(id)}`)
  return show ? String(show.id) : null
}

/** A show's details, requested by its TVmaze id. */
export function parseShow(s: Show | null): (Detail & { tvdb: string | null; imdb: string | null }) | null {
  if (!s) return null
  return {
    kind: 'show',
    title: s.name,
    year: yearOf(s.premiered),
    overview: text(s.summary),
    poster: s.image?.original ?? null,
    backdrop: null,
    genres: s.genres ?? [],
    runtime: s.averageRuntime || null,
    scores: s.rating?.average ? [{ source: 'tvmaze', value: s.rating.average, max: 10 }] : [],
    cast: (s._embedded?.cast ?? []).slice(0, 15).map((c) => ({ name: c.person.name, character: c.character?.name ?? '', photo: c.person.image?.original ?? null })),
    artist: null,
    request: { kind: 'show', providerId: String(s.id) },
    ratings: [],
    albums: [],
    ...none,
    seasons: parseSeasons(s),
    next: nextAiring(s, isoDay(new Date())),
    tvdb: s.externals?.thetvdb ? String(s.externals.thetvdb) : null,
    imdb: s.externals?.imdb ?? null,
  }
}

export const show = async (id: string) =>
  parseShow(await tvmaze<Show>(`/shows/${encodeURIComponent(id)}?embed[]=cast&embed[]=seasons&embed[]=episodes&embed[]=nextepisode`))

/** What airs next of a show known by its TheTVDB or IMDb id; `null` when TVmaze doesn't know it. */
export async function upcoming(tvdb: string | null | undefined, imdb: string | null | undefined): Promise<NextAiring | null> {
  const id = (tvdb && (await lookup('thetvdb', tvdb))) || (imdb && (await lookup('imdb', imdb)))
  const found = id ? await tvmaze<Show>(`/shows/${id}?embed[]=nextepisode&embed[]=seasons`) : null
  return found ? nextAiring(found, isoDay(new Date())) : null
}

type Hit = { show: Show }

/** Shows matching a name, without TMDB. */
export async function searchShows(query: string): Promise<Found[]> {
  const hits = (await tvmaze<Hit[]>(`/search/shows?q=${encodeURIComponent(query)}`)) ?? []
  return hits.map(({ show: s }) => ({
    kind: 'show',
    ref: `tvmaze-${s.id}`,
    providerId: String(s.id),
    title: s.name,
    subtitle: yearOf(s.premiered)?.toString() ?? null,
    poster: s.image?.original ?? null,
    rating: s.rating?.average ?? null,
  }))
}
