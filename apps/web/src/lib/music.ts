import type { Schemas } from '@lithium/api-client'
import { createStore } from './store'

type Item = Schemas['Item']

/** A track to play, on the server that has the copy. */
export type QueuedTrack = { server: string; item: Item }
/** What the music bar plays: a queue (an album's tracks) and where in it. */
export type Music = {
  queue: QueuedTrack[]
  index: number
  paused: boolean
  /** Under the title in the bar: the album. */ subtitle?: string
  /** The album's cover, for tracks without their own. */ poster?: string | null
}

export const music = createStore<Music | null>(null)
/** The bar's play/pause, set while it's mounted, so track rows can pause what plays. */
export const musicToggle: { current: (() => void) | null } = { current: null }

/** Music kinds: no "watched" for them. */
export const isMusic = (kind: string) => kind === 'artist' || kind === 'album' || kind === 'track'

/** The index `delta` away in a queue of `length`, or null past either end. */
export function stepIndex(length: number, index: number, delta: number): number | null {
  const next = index + delta
  return next >= 0 && next < length ? next : null
}

/** Whether `track` is the one the bar has (playing or paused). */
export function isCurrent(state: Music | null, track: QueuedTrack): boolean {
  const current = state?.queue[state.index]
  return !!current && current.server === track.server && current.item.id === track.item.id
}

/** Plays `queue` from `index`; the current track toggles pause instead. */
export function playTrack(queue: QueuedTrack[], index: number, about: { subtitle?: string; poster?: string | null } = {}) {
  const track = queue[index]
  if (!track) return
  if (isCurrent(music.get(), track) && musicToggle.current) return musicToggle.current()
  music.set({ queue, index, paused: false, ...about })
}

/** Moves through the queue; at either end it stays (and returns false). */
export function step(delta: number): boolean {
  const state = music.get()
  const next = state && stepIndex(state.queue.length, state.index, delta)
  if (state == null || next == null) return false
  music.set({ ...state, index: next, paused: false })
  return true
}

export const setPaused = (paused: boolean) => music.set((state) => (state && state.paused !== paused ? { ...state, paused } : state))
export const stopMusic = () => music.set(null)
