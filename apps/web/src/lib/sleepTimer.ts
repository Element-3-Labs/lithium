import type { Entry } from './queue'
import { createStore } from './store'

/** The sleep timer: at a time (fading out over the last seconds), or at the end of the song or album. */
export type Sleep = { at: number } | { end: 'song' | 'album' }

/** Per device and not kept: a restart forgets it. */
export const sleepTimer = createStore<Sleep | null>(null)

/** The music fades out over this long before a timed stop. */
export const SLEEP_FADE_MS = 10_000

export const sleepIn = (minutes: number, now = Date.now()): Sleep => ({ at: now + minutes * 60_000 })

/** Whether the queue stops (paused) once `current` ends, given what would follow it. */
export function sleepsAfter(sleep: Sleep | null, current: Pick<Entry, 'albumId'>, following?: Pick<Entry, 'albumId'>): boolean {
  if (!sleep || !('end' in sleep)) return false
  if (sleep.end === 'song') return true
  return following?.albumId == null || following.albumId !== current.albumId
}

/** The music's share of its volume at `now`: 1 until the fade, then down to 0 at the stop. */
export const sleepGain = (sleep: Sleep | null, now = Date.now()) => (sleep && 'at' in sleep ? Math.min(1, Math.max(0, (sleep.at - now) / SLEEP_FADE_MS)) : 1)

/** What the timer button says: the minutes left, or which end it waits for. */
export function sleepLabel(sleep: Sleep | null, now = Date.now()): string {
  if (!sleep) return 'Sleep timer'
  if ('end' in sleep) return sleep.end === 'song' ? 'Stops after this song' : 'Stops after this album'
  return `Stops in ${Math.max(1, Math.ceil((sleep.at - now) / 60_000))} min`
}
