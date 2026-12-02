import { cached, type Found, getJson, yearOf } from './cache'

const API = 'https://api.listenbrainz.org'
const COVERS = 'https://coverartarchive.org'
/** Titles per row. */
const COUNT = 20
const listenbrainz = <T>(path: string) => cached(`lb ${path}`, () => getJson<T>(`${API}${path}`))

/** A release group in stats (`release_group_name`, `artist_name`) or fresh releases (`release_name`, `artist_credit_name`). */
type Group = {
  release_group_mbid?: string | null
  release_group_name?: string
  release_name?: string
  artist_name?: string
  artist_credit_name?: string
  caa_release_mbid?: string | null
  release_date?: string
  release_group_primary_type?: string | null
  listen_count?: number
  artist_mbids?: string[]
}

/** Fresh releases in a window of `days` around today, on the side(s) asked; raw, for the calendar. */
export async function freshReleasesAround(days: number, past: boolean, future: boolean): Promise<FreshRelease[]> {
  const found = await listenbrainz<{ payload: { releases?: FreshRelease[] } }>(`/1/explore/fresh-releases/?days=${Math.min(90, Math.max(1, days))}&sort=release_date&past=${past}&future=${future}`)
  return found?.payload.releases ?? []
}
export type FreshRelease = Group

/** Albums, each release group once, with the cover ListenBrainz checked exists (the release's). */
export function parseAlbums(groups: Group[]): Found[] {
  const out: Found[] = []
  for (const g of groups) {
    const id = g.release_group_mbid
    const title = g.release_group_name ?? g.release_name
    if (!id || !title || out.length >= COUNT || out.some((o) => o.providerId === id)) continue
    out.push({
      kind: 'album',
      ref: `mb-${id}`,
      providerId: id,
      title,
      subtitle: g.artist_name ?? g.artist_credit_name ?? (yearOf(g.release_date)?.toString() || null),
      poster: g.caa_release_mbid ? `${COVERS}/release/${g.caa_release_mbid}/front-250` : `${COVERS}/release-group/${id}/front-250`,
      rating: null,
    })
  }
  return out
}

const artist = (id: string, name: string): Found => ({ kind: 'artist', ref: `mb-${id}`, providerId: id, title: name, subtitle: null, poster: null, rating: null })

/** The albums most listened to this week. */
export async function trendingAlbums(): Promise<Found[]> {
  const found = await listenbrainz<{ payload: { release_groups?: Group[] } }>('/1/stats/sitewide/release-groups?range=week&count=40')
  return parseAlbums(found?.payload.release_groups ?? [])
}

export function parseArtists(artists: { artist_mbid?: string | null; artist_name: string }[]): Found[] {
  return artists.flatMap((a) => (a.artist_mbid ? [artist(a.artist_mbid, a.artist_name)] : [])).slice(0, COUNT)
}

/** The artists most listened to this week. */
export async function topArtists(): Promise<Found[]> {
  const found = await listenbrainz<{ payload: { artists?: { artist_mbid?: string | null; artist_name: string }[] } }>('/1/stats/sitewide/artists?range=week&count=20')
  return parseArtists(found?.payload.artists ?? [])
}

/** Albums and EPs of the last two weeks, most listened first. */
export function parseFresh(releases: Group[]): Found[] {
  return parseAlbums(
    releases.filter((r) => r.release_group_primary_type === 'Album' || r.release_group_primary_type === 'EP').sort((a, b) => (b.listen_count ?? 0) - (a.listen_count ?? 0)),
  )
}

export async function freshReleases(): Promise<Found[]> {
  const found = await listenbrainz<{ payload: { releases?: Group[] } }>('/1/explore/fresh-releases/?days=14&sort=release_date&past=true&future=false')
  return parseFresh(found?.payload.releases ?? [])
}

type Similar = Record<string, { similar_artist_mbid: string; similar_artist_name: string; total_listen_count?: number }[]>

/** Artists like `mbid` (LB Radio), most listened first, without the artist itself. */
export function parseSimilar(found: Similar, mbid: string): Found[] {
  return Object.values(found)
    .flatMap((list) => list.slice(0, 1))
    .filter((s) => s.similar_artist_mbid !== mbid)
    .sort((a, b) => (b.total_listen_count ?? 0) - (a.total_listen_count ?? 0))
    .slice(0, COUNT)
    .map((s) => artist(s.similar_artist_mbid, s.similar_artist_name))
}

export async function similarArtists(mbid: string): Promise<Found[]> {
  const found = await listenbrainz<Similar>(
    `/1/lb-radio/artist/${encodeURIComponent(mbid)}?mode=easy&max_similar_artists=25&max_recordings_per_artist=1&pop_begin=0&pop_end=100`,
  )
  return parseSimilar(found ?? {}, mbid)
}
