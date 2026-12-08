import type { Schemas } from '@lithium/api-client'
import { formatDuration, formatRuntime, plural } from './format'
import { latest, type MergedChild, watchedAnywhere } from './titles'

type ItemDetail = Schemas['ItemDetail']

// What a title page shows, the same in every app (web pages/title/[ref].tsx, the Apple TV's title/[ref]).

export const CHILD_NOUN: Record<string, string> = { show: 'season', season: 'episode', artist: 'album', album: 'track' }
export const CHILDREN_HEADING: Record<string, string> = { show: 'Seasons', season: 'Episodes', artist: 'Albums', album: 'Tracks' }

export const isMusic = (kind: string) => kind === 'artist' || kind === 'album' || kind === 'track'
/** What the queue can hold, and the containers it can fill from. */
export const isQueueable = (kind: string) => isMusic(kind) || kind === 'video'
/** Titles that play themselves (the others play a child). */
export const isPlayable = (kind: string) => ['movie', 'episode', 'track', 'video'].includes(kind)

export type CoverShape = 'poster' | 'square' | 'round' | 'video'
/** The cover's shape: an artist round, music square, episodes and videos wide, the rest a poster. */
export const coverShape = (kind: string): CoverShape => (kind === 'artist' ? 'round' : ['album', 'track'].includes(kind) ? 'square' : ['episode', 'video'].includes(kind) ? 'video' : 'poster')

/** The facts line under a title; `children`: how many it holds, merged across servers. */
export function titleFacts(item: ItemDetail, children: number): string[] {
  const count = Math.max(item.child_count, children)
  return [
    item.year,
    formatRuntime(item.runtime),
    ...item.studios.slice(0, 1),
    item.kind === 'episode' && item.index_number != null ? `Episode ${item.index_number}` : null,
    item.air_date && item.kind === 'episode' ? new Date(item.air_date).toLocaleDateString('en-US', { dateStyle: 'medium' }) : null,
    count ? plural(count, CHILD_NOUN[item.kind] ?? 'item') : null,
    ...item.genres.slice(0, 3),
  ].filter((f): f is string | number => !!f).map(String)
}

/** The episode to play next: the one in progress, else the first unwatched, else the first. */
export function pickEpisode<T extends MergedChild>(episodes: T[]): T | null {
  return episodes.find((e) => latest(e.sources)) ?? episodes.find((e) => !watchedAnywhere(e.sources)) ?? episodes[0] ?? null
}

/** The main button for a show's or season's next episode: "Play S1 · E2", or "Resume S1 · E2 from 12:03". */
export function nextUpLabel(nextUp: MergedChild, season: number | null | undefined): string {
  const code = season != null && nextUp.index != null ? `S${season} · E${nextUp.index}` : nextUp.title
  const resume = latest(nextUp.sources)
  return resume ? `Resume ${code} from ${formatDuration(resume.item.position)}` : `Play ${code}`
}

/** "Mark watched", "Mark all watched" (a show or season) or "Mark unwatched". */
export const watchedLabel = (watched: boolean, playable: boolean) => (watched ? 'Mark unwatched' : playable ? 'Mark watched' : 'Mark all watched')
