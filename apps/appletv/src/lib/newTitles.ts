import type { Schemas } from '@lithium/api-client'

type Filters = Schemas['Filters']
type Announce = Schemas['Announce']

/** What counts as new, in the server's order (web components/settings/NewTitleFilters.tsx). */
export const PARTS: { key: keyof Announce; label: string; hint?: string }[] = [
  { key: 'movies', label: 'Movies' },
  { key: 'shows', label: 'New shows' },
  { key: 'seasons', label: 'New seasons', hint: 'Of shows already in the library' },
  { key: 'specials', label: 'Specials', hint: 'Season 0: extras, behind the scenes' },
  { key: 'albums', label: 'Albums' },
  { key: 'videos', label: 'Videos' },
]
/** Its default: all but specials. */
export const DEFAULT_ANNOUNCE: Announce = { movies: true, shows: true, seasons: true, specials: false, albums: true, videos: true }

/** Genres shown to choose from: the most common ones. */
export const GENRES_SHOWN = 40

/** Genres of several libraries, most titles first. */
export function genresByCount(lists: { label: string; count: number }[][]): string[] {
  const counts = new Map<string, number>()
  for (const { label, count } of lists.flat()) counts.set(label, (counts.get(label) ?? 0) + count)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([label]) => label)
}

/** The genre chips: the skipped ones (kept even when rare), then the most common. */
export const genreChips = (skipped: string[], genres: string[]) => [...new Set([...skipped, ...genres.slice(0, GENRES_SHOWN)])]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const isSkipped = (skipped: string[], genre: string) => skipped.some((s) => same(s, genre))

/** Skips `genre`, or stops skipping it (case aside). */
export const toggleGenre = (skipped: string[], genre: string) => (isSkipped(skipped, genre) ? skipped.filter((s) => !same(s, genre)) : [...skipped, genre])

/** A library switched on or off among the chosen ones; the last one stays (none would be every library). */
export function toggleLibrary(chosen: number[], id: number, on: boolean): number[] {
  if (on) return chosen.includes(id) ? chosen : [...chosen, id]
  return chosen.length === 1 && chosen[0] === id ? chosen : chosen.filter((c) => c !== id)
}

/** How many parts differ from "everything new" (the card's status). */
export const chosenParts = (filters: Filters | undefined) => [filters?.libraries?.length, filters?.skip_genres?.length, filters?.announce].filter(Boolean).length

/** The person's filters as sent: no libraries chosen means every library (`null`). */
export const filtersToSend = (filters: Filters): Filters => ({ ...filters, libraries: filters.libraries?.length ? filters.libraries : null })
