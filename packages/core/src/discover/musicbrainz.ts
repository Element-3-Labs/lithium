import { cached, type Detail, type Found, getJson, none, type Track, yearOf } from './cache'
import { albumTracks } from './itunes'
import { locale, musicbrainzViaServer } from './tmdb'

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
/** Tries of a request MusicBrainz answers busy (503) to: 2, 4, 8 then 16 s apart, half a minute in all. */
const TRIES = 5
/**
 * A MusicBrainz GET: through the signed-in server, which paces, retries and shares answers
 * between devices; else (no server, or one too old) directly, paced. MusicBrainz answers 503 when
 * it sheds load, or when this address went over its rate: then it's tried again later, and every
 * other call waits too.
 */
const musicbrainz = <T>(path: string, query: Record<string, string>, tries = TRIES) =>
  cached(`mb ${path}?${new URLSearchParams(query)}`, async () => {
    const viaServer = await musicbrainzViaServer(path, query)
    if (viaServer !== undefined) return viaServer as T | null
    const url = `${API}${path}?${new URLSearchParams({ ...query, fmt: 'json' })}`
    for (let attempt = 1; ; attempt++) {
      await pace()
      try {
        return await getJson<T>(url)
      } catch (e) {
        if (attempt === tries || !String(e).includes('answered 503')) throw e
        const wait = 2000 * 2 ** (attempt - 1)
        next = Math.max(next, Date.now() + wait)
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

/** Albums found per page; artists come with the first page only. */
const MUSIC_PAGE = 20

/** Artists and albums matching a search, artists first; one of the two answering is enough. */
export async function searchMusic(query: string, page = 1): Promise<{ items: Found[]; more: boolean }> {
  const [groupsAnswer, artistsAnswer] = await Promise.allSettled([
    musicbrainz<{ 'release-groups'?: Group[]; count?: number }>('/release-group', { query, limit: String(MUSIC_PAGE), offset: String((page - 1) * MUSIC_PAGE) }),
    page === 1 ? musicbrainz<{ artists?: Artist[] }>('/artist', { query, limit: '8' }) : null,
  ])
  // MusicBrainz sheds searches when busy: show what answered, fail only when nothing did.
  if (groupsAnswer.status === 'rejected' && (page > 1 || artistsAnswer.status === 'rejected')) throw groupsAnswer.reason
  const groups = groupsAnswer.status === 'fulfilled' ? groupsAnswer.value : null
  const artists = artistsAnswer.status === 'fulfilled' ? artistsAnswer.value : null
  const albums = (groups?.['release-groups'] ?? []).map((g) => {
    const [found] = parseAlbums([g])
    return { ...found!, subtitle: parseAlbum(g)?.artist ?? found!.subtitle }
  })
  const people: Found[] = (artists?.artists ?? []).map((a) => ({ kind: 'artist', ref: `mb-${a.id}`, providerId: a.id, title: a.name, subtitle: a.disambiguation || null, poster: null, rating: null }))
  return { items: [...people, ...albums], more: (groups?.count ?? 0) > page * MUSIC_PAGE }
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
  // MusicBrainz answers 400, not 404, to what isn't one of its ids.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mbid)) return null
  const id = encodeURIComponent(mbid)
  const album = parseAlbum(await musicbrainz<Group>(`/release-group/${id}`, { inc: 'genres artist-credits' }))
  if (album) {
    // iTunes' tracks come with previews; MusicBrainz's (a query it often refuses when busy) are
    // for albums iTunes doesn't sell.
    const tracks = await albumTracks(album.artist ?? '', album.title, locale().region)
    if (tracks.length) return { ...album, tracks }
    // Tried twice only: the album shows without its tracks rather than wait for them.
    const releases = await musicbrainz<{ releases?: Release[] }>('/release', { 'release-group': mbid, inc: 'recordings', status: 'official', limit: '10' }, 2).catch(() => null)
    return { ...album, tracks: parseTracks(releases?.releases ?? []) }
  }
  const artist = await musicbrainz<Artist>(`/artist/${id}`, { inc: 'genres' })
  if (!artist) return null
  const groups = await musicbrainz<{ 'release-groups'?: Group[] }>('/release-group', { artist: mbid, type: 'album|ep', limit: '100' })
  const albums = parseAlbums(groups?.['release-groups'] ?? [])
  return {
    ...empty,
    kind: 'artist',
    title: artist.name,
    year: yearOf(artist['life-span']?.begin),
    overview: artist.disambiguation || null,
    // An artist's picture is their newest album's cover, as in the libraries.
    poster: albums[0] ? cover(albums[0].providerId) : null,
    genres: (artist.genres ?? []).map((g) => g.name),
    artist: null,
    request: { kind: 'artist', providerId: id },
    albums,
  }
}
