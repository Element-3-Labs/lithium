import { cached, type Detail, type Found, getJson, yearOf } from './cache'

const API = 'https://musicbrainz.org/ws/2'
const COVERS = 'https://coverartarchive.org'

// MusicBrainz allows one request per second; a browser can't send the User-Agent it asks for, so
// Discover only calls it to open an album or artist page.
let next = 0
async function pace() {
  const wait = next - Date.now()
  next = Math.max(next, Date.now()) + 1100
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}
/** A MusicBrainz GET, paced; a 503 (MusicBrainz shedding load) is tried again twice, 2 s apart. */
const musicbrainz = <T>(path: string) =>
  cached(`mb ${path}`, async () => {
    const url = `${API}${path}${path.includes('?') ? '&' : '?'}fmt=json`
    for (let attempt = 1; ; attempt++) {
      await pace()
      try {
        return await getJson<T>(url)
      } catch (e) {
        if (attempt === 3 || !String(e).includes('answered 503')) throw e
        await new Promise((r) => setTimeout(r, 2000))
      }
    }
  })

type Group = {
  id: string
  title: string
  'first-release-date'?: string
  'primary-type'?: string | null
  genres?: { name: string }[]
  'artist-credit'?: { name: string; joinphrase?: string }[]
}
type Artist = { id: string; name: string; disambiguation?: string; genres?: { name: string }[]; 'life-span'?: { begin?: string | null } }

const cover = (id: string) => `${COVERS}/release-group/${id}/front-500`
const empty = { backdrop: null, runtime: null, scores: [], cast: [], ratings: [], albums: [] }

export function parseAlbum(g: Group | null): Detail | null {
  if (!g) return null
  return {
    ...empty,
    kind: 'album',
    title: g.title,
    year: yearOf(g['first-release-date']),
    overview: null,
    poster: cover(g.id),
    genres: (g.genres ?? []).map((x) => x.name),
    artist: (g['artist-credit'] ?? []).map((c) => `${c.name}${c.joinphrase ?? ''}`).join('') || null,
    request: { kind: 'album', providerId: g.id },
  }
}

/** An artist's albums and EPs, newest first. */
export function parseAlbums(groups: Group[]): Found[] {
  return [...groups]
    .sort((a, b) => (b['first-release-date'] ?? '').localeCompare(a['first-release-date'] ?? ''))
    .map((g) => ({
      kind: 'album',
      ref: `mb-${g.id}`,
      providerId: g.id,
      title: g.title,
      subtitle: yearOf(g['first-release-date'])?.toString() ?? null,
      poster: cover(g.id).replace('front-500', 'front-250'),
      rating: null,
    }))
}

/** An album (release group), else an artist with their albums; `null` when MusicBrainz knows neither. */
export async function albumOrArtist(mbid: string): Promise<Detail | null> {
  const id = encodeURIComponent(mbid)
  const album = parseAlbum(await musicbrainz<Group>(`/release-group/${id}?inc=genres+artist-credits`))
  if (album) return album
  const artist = await musicbrainz<Artist>(`/artist/${id}?inc=genres`)
  if (!artist) return null
  const groups = await musicbrainz<{ 'release-groups'?: Group[] }>(`/release-group?artist=${id}&type=album|ep&limit=100`)
  return {
    ...empty,
    kind: 'artist',
    title: artist.name,
    year: yearOf(artist['life-span']?.begin),
    overview: artist.disambiguation || null,
    poster: null,
    genres: (artist.genres ?? []).map((g) => g.name),
    artist: null,
    request: null,
    albums: parseAlbums(groups?.['release-groups'] ?? []),
  }
}
