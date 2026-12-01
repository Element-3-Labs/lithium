import { cached, type Detail, type Found, getJson, none, type Track, yearOf } from './cache'
import { withPreviews } from './itunes'
import { locale } from './tmdb'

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
const empty = { backdrop: null, runtime: null, scores: [], cast: [], ratings: [], albums: [], ...none }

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

/** Albums and artists matching a search, albums first. */
export async function searchMusic(query: string): Promise<Found[]> {
  const q = encodeURIComponent(query)
  const [groups, artists] = await Promise.all([
    musicbrainz<{ 'release-groups'?: Group[] }>(`/release-group?query=${q}&limit=20`),
    musicbrainz<{ artists?: Artist[] }>(`/artist?query=${q}&limit=8`),
  ])
  const albums = (groups?.['release-groups'] ?? []).map((g) => {
    const [found] = parseAlbums([g])
    return { ...found!, subtitle: parseAlbum(g)?.artist ?? found!.subtitle }
  })
  const people: Found[] = (artists?.artists ?? []).map((a) => ({ kind: 'artist', ref: `mb-${a.id}`, providerId: a.id, title: a.name, subtitle: a.disambiguation || null, poster: null, rating: null }))
  return [...albums, ...people]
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

type Release = { date?: string; media?: { tracks?: { title: string; length?: number | null }[] }[] }

/** The tracks of a release group's earliest release, numbered across its discs. */
export function parseTracks(releases: Release[]): Track[] {
  const first = [...releases].filter((r) => r.media?.length).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))[0]
  return (first?.media ?? []).flatMap((m) => m.tracks ?? []).map((t, i) => ({ n: i + 1, title: t.title, length: t.length ? Math.round(t.length / 1000) : null, preview: null }))
}

/** An album (release group), else an artist with their albums; `null` when MusicBrainz knows neither. */
export async function albumOrArtist(mbid: string): Promise<Detail | null> {
  const id = encodeURIComponent(mbid)
  const album = parseAlbum(await musicbrainz<Group>(`/release-group/${id}?inc=genres+artist-credits`))
  if (album) {
    const releases = await musicbrainz<{ releases?: Release[] }>(`/release?release-group=${id}&inc=recordings&status=official&limit=10`).catch(() => null)
    const tracks = parseTracks(releases?.releases ?? [])
    return { ...album, tracks: tracks.length ? await withPreviews(tracks, album.artist ?? '', album.title, locale().region) : [] }
  }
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
