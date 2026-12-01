import { cached, getJson, type Track } from './cache'

const API = 'https://itunes.apple.com'

type Album = { collectionId: number; collectionName: string; artistName: string }
type Song = { wrapperType: string; trackName?: string; trackNumber?: number; discNumber?: number; previewUrl?: string }

/** Lowercase letters and digits only, without "(Remastered)" and the like: titles compare by it. */
const plain = (title: string) =>
  title
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]/g, '')
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '')

/**
 * Gives each track the preview of the iTunes song of the same title, else of the same position
 * when both lists have as many tracks.
 */
export function attachPreviews(tracks: Track[], songs: Song[]): Track[] {
  const list = songs.filter((s) => s.wrapperType === 'track' && s.previewUrl).sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0))
  const byTitle = new Map(list.map((s) => [plain(s.trackName ?? ''), s.previewUrl!]))
  return tracks.map((t, i) => ({ ...t, preview: byTitle.get(plain(t.title)) ?? (list.length === tracks.length ? list[i]!.previewUrl! : null) }))
}

/** The iTunes album that matches, else the first result. */
export function pickAlbum(albums: Album[], album: string): Album | null {
  return albums.find((a) => plain(a.collectionName) === plain(album)) ?? albums[0] ?? null
}

/** An album's tracks with 30-second previews from the iTunes store of `country`; unchanged when none is found. */
export function withPreviews(tracks: Track[], artist: string, album: string, country: string): Promise<Track[]> {
  return cached(`itunes ${artist} ${album} ${country}`, async () => {
    const term = encodeURIComponent(`${artist} ${album}`)
    const found = await getJson<{ results: Album[] }>(`${API}/search?term=${term}&entity=album&limit=10&country=${country}`)
    const match = pickAlbum(found?.results ?? [], album)
    if (!match) return tracks
    const songs = await getJson<{ results: Song[] }>(`${API}/lookup?id=${match.collectionId}&entity=song&country=${country}`)
    return attachPreviews(tracks, songs?.results ?? [])
  }).catch(() => tracks)
}
