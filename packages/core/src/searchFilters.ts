import type { Schemas } from '@lithium/api-client'
import type { Found } from './discover/cache'

type Item = Schemas['Item']
type ItemKind = Item['kind']

/** The kinds Search narrows to, one at a time. */
export type SearchKind = 'all' | 'movie' | 'show' | 'music' | 'video' | 'radio'

/** Each kind's pill, and the library kind that has it (a kind no library has isn't offered). */
export const SEARCH_KINDS: { value: SearchKind; label: string; library?: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies', library: 'movies' },
  { value: 'show', label: 'TV Shows', library: 'shows' },
  { value: 'music', label: 'Music', library: 'music' },
  { value: 'video', label: 'Videos', library: 'other' },
  { value: 'radio', label: 'Radio', library: 'radio' },
]

/** Search's year choices: decades, newest first, then everything older. */
export const DECADES: { value: string; label: string; from?: number; to: number }[] = [
  ...[2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950].map((from) => ({ value: `${from}s`, label: `${from}s`, from, to: from + 9 })),
  { value: 'older', label: 'Before 1950', to: 1949 },
]

export type SearchFilters = { kind: SearchKind; year: string | null; platform: number | null }

/** The filters in a Search address (`kind`, `year`, `platform`); anything unknown is All or Any. */
export function parseFilters(params: URLSearchParams): SearchFilters {
  const kind = SEARCH_KINDS.find((k) => k.value === params.get('kind'))?.value ?? 'all'
  const year = DECADES.find((d) => d.value === params.get('year'))?.value ?? null
  const id = Number(params.get('platform'))
  const platform = Number.isInteger(id) && id > 0 ? id : null
  // A platform is about movies and shows: other kinds drop it.
  return { kind, year, platform: PLATFORM_KINDS.includes(kind) ? platform : null }
}

/** The address of a search with its filters (only what isn't the default). */
export function filterParams(q: string, filters: SearchFilters): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ q, kind: filters.kind === 'all' ? '' : filters.kind, year: filters.year ?? '', platform: filters.platform ? String(filters.platform) : '' }).filter(([, v]) => v),
  )
}

/** The kinds a platform filter applies to: streaming services carry movies and shows. */
export const PLATFORM_KINDS: SearchKind[] = ['all', 'movie', 'show']

/** The kinds offered: All, then those the person's libraries have; with a platform, movies and shows only. */
export function offeredKinds(libraryKinds: string[], platform: number | null): SearchKind[] {
  return SEARCH_KINDS.filter((k) => !k.library || libraryKinds.includes(k.library))
    .map((k) => k.value)
    .filter((k) => !platform || PLATFORM_KINDS.includes(k))
}

/** The year bounds of a choice, as the server takes them. */
export function yearRange(year: string | null): { year_from?: number; year_to?: number } {
  const decade = DECADES.find((d) => d.value === year)
  return decade ? { ...(decade.from !== undefined && { year_from: decade.from }), year_to: decade.to } : {}
}

/** Whether a year is within a choice; without a year, only when no year is chosen. */
export function inYears(value: number | null | undefined, year: string | null): boolean {
  const { year_from, year_to } = yearRange(year)
  if (year_to === undefined) return true
  return value != null && value <= year_to && (year_from === undefined || value >= year_from)
}

/**
 * The sections of a search under a kind, each asked of every server: `kind` is the server's (none:
 * top-level titles of every kind). The first is the titles section (with "More titles" from the
 * providers); `rows` caps a section shown as a short row, with no "Load more".
 */
export type SearchSection = { key: string; title: string; kind?: ItemKind; rows?: number; songs?: boolean }
export function searchQueries(kind: SearchKind): SearchSection[] {
  const own = 'In your libraries'
  switch (kind) {
    case 'all':
      return [{ key: 'titles', title: own }, { key: 'album', title: 'Albums', kind: 'album', rows: 12 }, { key: 'track', title: 'Songs', kind: 'track', rows: 12, songs: true }]
    case 'music':
      return [{ key: 'artist', title: 'Artists', kind: 'artist' }, { key: 'album', title: 'Albums', kind: 'album' }, { key: 'track', title: 'Songs', kind: 'track', songs: true }]
    case 'radio':
      return [{ key: 'station', title: 'Stations', kind: 'station' }, { key: 'mix', title: 'Mixes', kind: 'mix' }]
    default:
      return [{ key: kind, title: own, kind }]
  }
}

/** The providers' kinds searched for "More titles" under a kind (none: no provider has it). */
export function providerKinds(kind: SearchKind): ('movie' | 'show' | 'music')[] {
  return kind === 'all' ? ['movie', 'show'] : kind === 'movie' || kind === 'show' || kind === 'music' ? [kind] : []
}

/** The providers' titles within the chosen years. */
export const foundInYears = (found: Found[], year: string | null) => found.filter((f) => inYears(f.year, year))

/** TMDB's id and kind of a title, to ask where it streams: a library item by its ids, a provider's title by its ref. */
export function tmdbOf(title: { item: Pick<Item, 'kind' | 'external_ids'> } | { found: Found }): { kind: 'movie' | 'tv'; id: string } | null {
  if ('item' in title) {
    const { kind, external_ids: ids } = title.item
    const id = (ids as Record<string, string> | null | undefined)?.tmdb
    return id && (kind === 'movie' || kind === 'show') ? { kind: kind === 'movie' ? 'movie' : 'tv', id } : null
  }
  const { found } = title
  if (found.kind === 'movie' && found.ref.startsWith('tmdb-')) return { kind: 'movie', id: found.ref.slice(5) }
  if (found.kind === 'show' && found.ids?.tmdb) return { kind: 'tv', id: found.ids.tmdb }
  return null
}
