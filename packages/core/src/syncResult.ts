// How a sync's result reads: the admins' Plex connection and each person's own Plex (web and Apple TV).
import type { Schemas } from '@lithium/api-client'

/** How each count reads, for one and for several. */
const COUNT_WORDS: Record<string, [string, string]> = {
  added: ['added', 'added'],
  already: ['already wanted', 'already wanted'],
  unmatched: ['not in Lithium', 'not in Lithium'],
  'watched or resumed': ['watched or resumed', 'watched or resumed'],
  plays: ['play', 'plays'],
  playlists: ['playlist', 'playlists'],
  'playlist items': ['playlist item', 'playlist items'],
  'playlist items missing': ['playlist track not in Lithium', 'playlist tracks not in Lithium'],
  'playlist repeats': ['playlist repeat kept once', 'playlist repeats kept once'],
  ratings: ['rating', 'ratings'],
  favorites: ['favorite', 'favorites'],
  played: ['track played', 'tracks played'],
  erased: ['erased first', 'erased first'],
  hidden: ['title in a library they can’t see', 'titles in libraries they can’t see'],
}

/** What each run finds again, so not news. */
const MISSES = ['unmatched', 'playlist items missing', 'playlist repeats', 'hidden']

/** "35 added · 5 already wanted · 2 not in Lithium"; "Nothing new · 1 not in Lithium" */
export function resultSummary(result: Schemas['SyncResult'] | null | undefined): string {
  const counts = result?.counts ?? {}
  const parts = Object.entries(counts).map(([key, n]) => `${n} ${COUNT_WORDS[key]?.[n === 1 ? 0 : 1] ?? key}`)
  if (Object.keys(counts).every((key) => MISSES.includes(key))) parts.unshift('Nothing new')
  return parts.join(' · ')
}

