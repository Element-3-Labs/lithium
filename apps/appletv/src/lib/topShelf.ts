import { absolute, type RecentRow, splitThumbhash, titleRef } from '@lithium/core'
import type { ServerEntry } from './servers'

/** The Top Shelf's titles: how many, and the poster width fetched (tvOS draws them about 400 points wide, at 2×). */
export const SHELF_SIZE = 12
const POSTER_WIDTH = 800
/** Video only: music stays off the Top Shelf. The server takes movies and shows (home videos always come); an older one ignores it. */
export const SHELF_QUERY = 'movie,show'
const SHELF_KINDS = ['movie', 'show', 'video']

export type ShelfItem = { title: string; image: string; headers: Record<string, string>; open: string; play: string }

/** What the Top Shelf shows: the newest videos with a poster, each opening (or playing) its page in the app. */
export function shelfItems(rows: RecentRow[], servers: Pick<ServerEntry, 'key' | 'url' | 'token'>[]): ShelfItem[] {
  return rows
    .flatMap(({ server, item }) => {
      const at = servers.find((s) => s.key === server)
      const { url: poster } = splitThumbhash(item.poster_url)
      if (!at || !poster || !SHELF_KINDS.includes(item.kind)) return []
      const provider = /^https?:\/\//.test(poster)
      const headers: Record<string, string> = { Accept: 'image/jpeg,image/*' }
      if (!provider && at.token) headers.Authorization = `Bearer ${at.token}`
      const open = `lithium://title/${encodeURIComponent(titleRef(item, server))}`
      return [{ title: item.title, image: provider ? poster : absolute(at.url, `${poster}${poster.includes('?') ? '&' : '?'}width=${POSTER_WIDTH}`), headers, open, play: `${open}?do=play` }]
    })
    .slice(0, SHELF_SIZE)
}
