import { cached, type Detail, type Found, getJson, yearOf } from './cache'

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
  externals?: { thetvdb?: number | null; imdb?: string | null }
  _embedded?: { cast?: { person: { name: string; image?: { original?: string | null } | null }; character?: { name: string } | null }[] }
}
type Episode = { season: number; number: number | null; show?: Show; _embedded?: { show: Show } }

/** A show airing, and whether this is a season's first episode. */
export type Airing = { show: Found; premiere: boolean; weight: number }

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
      },
    })
  }
  return out.sort((a, b) => b.weight - a.weight)
}

/** Shows airing on `date` (YYYY-MM-DD). */
export async function schedule(date: string, country: string): Promise<Airing[]> {
  const [tv, web] = await Promise.all([tvmaze<Episode[]>(`/schedule?country=${country}&date=${date}`), tvmaze<Episode[]>(`/schedule/web?date=${date}`)])
  return parseSchedule([...(tv ?? []), ...(web ?? [])])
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
    tvdb: s.externals?.thetvdb ? String(s.externals.thetvdb) : null,
    imdb: s.externals?.imdb ?? null,
  }
}

export const show = async (id: string) => parseShow(await tvmaze<Show>(`/shows/${encodeURIComponent(id)}?embed=cast`))
