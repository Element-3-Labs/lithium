import type { Schemas } from '@lithium/api-client'
import { parseRef } from './titles'

/**
 * The page Back goes to from `pathname`, wherever the person came from: the page above it, Home
 * last. A title page knows better from its data (`titleParent`). `null` on Home.
 */
export function pageParent(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean)
  if (!parts.length) return null
  const [top, a, b, c] = parts
  if ((top === 'discover' || top === 'playlists' || top === 'settings') && a) return `/${top}`
  if (top === 'server' && a) {
    if (b === 'wanted' && c) return `/server/${a}/wanted`
    return b ? `/server/${a}` : '/server'
  }
  return '/'
}

/**
 * The page above a title's: an episode's season, a season's show, an album's artist, a track's
 * album; else its library. `ref` is the page's reference, `server` the one `item` comes from.
 */
export function titleParent(ref: string, item: Pick<Schemas['Item'], 'kind' | 'parent_id' | 'library_id'>, server: string): string {
  // A merged season or episode is named inside its show's reference: one step up is in the name.
  const parsed = parseRef(ref)
  if (parsed?.by === 'provider' && parsed.season !== undefined) return `/title/${ref.replace(/(e\d+|~\d+)$/, '')}`
  if (UNDER_PARENT.includes(item.kind) && item.parent_id != null) return `/title/s-${encodeURIComponent(server)}-${item.parent_id}`
  return `/libraries/${server}/${item.library_id}`
}

const UNDER_PARENT = ['episode', 'season', 'album', 'track']
