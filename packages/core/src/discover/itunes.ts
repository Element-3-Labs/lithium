import { cached, getJson, type Track } from './cache'

const API = 'https://itunes.apple.com'

type Album = { collectionId: number; collectionName: string; artistName: string }
type Song = { wrapperType: string; trackName?: string; trackNumber?: number; discNumber?: number; trackTimeMillis?: number; previewUrl?: string }

/**
 * Lowercase letters and digits of any script, without accents, iTunes' " - EP" / " - Single" or
 * "(Remastered)" and the like: titles and names compare by it.
 */
export const plain = (title: string) =>
  title
    .toLowerCase()
    .replace(/\s+-\s+(ep|single)$/, '')
    .replace(/\s*[([].*?[)\]]/g, '')
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')

/** An iTunes album's songs as tracks, in disc then track order, each with its preview when it has one. */
export function parseSongs(songs: Song[]): Track[] {
  return songs
    .filter((s) => s.wrapperType === 'track' && s.trackName)
    .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0))
    .map((s, i) => ({ n: i + 1, title: s.trackName!, length: s.trackTimeMillis ? Math.round(s.trackTimeMillis / 1000) : null, preview: s.previewUrl ?? null }))
}

/** The iTunes album of that name by that artist (either name may hold the other: "j-hope" in "j-hope & GloRilla"); none rather than another album. */
export function pickAlbum(albums: Album[], album: string, artist: string): Album | null {
  const name = plain(album)
  const by = plain(artist)
  if (!name) return null
  return albums.find((a) => plain(a.collectionName) === name && (!by || plain(a.artistName).includes(by) || by.includes(plain(a.artistName)))) ?? null
}

const searchAlbums = async (term: string, country: string) =>
  (await getJson<{ results: Album[] }>(`${API}/search?term=${encodeURIComponent(term)}&entity=album&limit=25&country=${country}`))?.results ?? []

/** An album's tracks with their 30-second previews, from the iTunes store of `country`; none when it isn't there. */
export function albumTracks(artist: string, album: string, country: string): Promise<Track[]> {
  return cached(`itunes ${artist} ${album} ${country}`, async () => {
    // iTunes' search is loose: artist and title together, else the title alone among more albums.
    const match = pickAlbum(await searchAlbums(`${artist} ${album}`, country), album, artist) ?? pickAlbum(await searchAlbums(album, country), album, artist)
    if (!match) return []
    const songs = await getJson<{ results: Song[] }>(`${API}/lookup?id=${match.collectionId}&entity=song&country=${country}`)
    return parseSongs(songs?.results ?? [])
  }).catch((): Track[] => [])
}
