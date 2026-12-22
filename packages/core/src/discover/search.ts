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

/**
 * Titles of the kinds asked, taking turns (each list in its own order), and the providers that didn't
 * answer (`TMDB`, `MusicBrainz`: it sheds load when busy), to say so instead of "nothing matches".
 */
export async function providerTitles(
  kinds: DiscoverKind[],
  query: string,
  maxAge: number | null,
  search: typeof searchTitles = searchTitles,
): Promise<{ titles: Found[]; unanswered: string[] }> {
  const lists = await Promise.all(kinds.map((kind) => search(kind, query, maxAge).then((p) => p.items, () => null)))
  const titles = Array.from({ length: Math.max(0, ...lists.map((l) => l?.length ?? 0)) }, (_, i) => lists.map((l) => l?.[i]))
    .flat()
    .filter((t): t is Found => !!t)
  const unanswered = [...new Set(kinds.filter((_, i) => !lists[i]).map((kind) => (kind === 'music' ? 'MusicBrainz' : 'TMDB')))]
  return { titles, unanswered }
}
