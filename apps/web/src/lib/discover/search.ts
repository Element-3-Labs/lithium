import type { Found } from './cache'
import { searchMusic } from './musicbrainz'
import type { DiscoverKind, RowPage } from './rows'
import { type Page, parseList, tmdb, tmdbReady, toFound } from './tmdb'
import { searchShows } from './tvmaze'

/**
 * Titles of a kind matching `query`: movies and shows from TMDB (shows from TVmaze without its
 * key; none for kids then, TVmaze has no ratings), music from MusicBrainz. Kids see their age only.
 * `page` counts from 1; TVmaze answers in one page.
 */
export async function searchTitles(kind: DiscoverKind, query: string, maxAge: number | null, page = 1): Promise<RowPage> {
  if (kind === 'music') return searchMusic(query, page)
  if (!(await tmdbReady())) return { items: kind === 'show' && maxAge === null && page === 1 ? await searchShows(query) : [], more: false }
  const tmdbKind = kind === 'movie' ? 'movie' : 'tv'
  const answer = await tmdb<Page>(`/search/${tmdbKind}`, { query, include_adult: 'false', page: String(page) })
  const items = (await Promise.all(parseList(answer).map((l) => toFound(tmdbKind, l, maxAge)))).filter((f): f is Found => !!f)
  // TMDB serves at most 500 pages; ten is plenty for a search.
  return { items, more: page < Math.min(answer?.total_pages ?? 1, 10) }
}
