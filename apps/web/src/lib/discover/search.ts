import type { Found } from './cache'
import { searchMusic } from './musicbrainz'
import type { DiscoverKind } from './rows'
import { type Page, parseList, tmdb, tmdbKey, toFound } from './tmdb'
import { searchShows } from './tvmaze'

/**
 * Titles of a kind matching `query`: movies and shows from TMDB (shows from TVmaze without its
 * key; none for kids then, TVmaze has no ratings), music from MusicBrainz. Kids see their age only.
 */
export async function searchTitles(kind: DiscoverKind, query: string, maxAge: number | null): Promise<Found[]> {
  if (kind === 'music') return searchMusic(query)
  if (!tmdbKey()) return kind === 'show' && maxAge === null ? searchShows(query) : []
  const tmdbKind = kind === 'movie' ? 'movie' : 'tv'
  const found = parseList(await tmdb<Page>(`/search/${tmdbKind}`, { query, include_adult: 'false' }))
  return (await Promise.all(found.map((l) => toFound(tmdbKind, l, maxAge)))).filter((f): f is Found => !!f)
}
