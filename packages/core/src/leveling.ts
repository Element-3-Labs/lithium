import type { Schemas } from '@lithium/api-client'

/** How songs are brought to the same loudness: the person's choice, kept with their equalizer. */
export type Leveling = Schemas['Leveling']

type Song = Pick<Schemas['Item'], 'parent_id' | 'index_number' | 'track_gain' | 'album_gain'>

/** Album gain keeps an album's quiet songs quiet next to its loud ones; it's used while the album plays in order. */
const inOrder = (song: Song, before?: Song | null, after?: Song | null) =>
  song.parent_id != null &&
  ((before?.parent_id === song.parent_id && (before.index_number ?? 0) < (song.index_number ?? 0)) ||
    (after?.parent_id === song.parent_id && (after.index_number ?? 0) > (song.index_number ?? 0)))

/**
 * The gain (dB) that levels `song`, as the server measured it: Auto takes its album's gain while
 * the songs `before` and `after` it in the queue are from its album in order, else its own; 0
 * when off or not measured yet.
 */
export function levelGain(mode: Leveling | undefined, song: Song, before?: Song | null, after?: Song | null): number {
  const album = song.album_gain ?? song.track_gain
  const gain =
    mode === 'off' ? null
    : mode === 'track' ? song.track_gain
    : mode === 'album' ? album
    : inOrder(song, before, after) ? album
    : song.track_gain
  return gain ?? 0
}

/**
 * How a device applies `gain` (dB): `volume`, a factor of its own volume (1 at most when it
 * can't boost), and `server`, the dB left for the server to convert in (`gain_db`).
 */
export function gainSplit(gain: number, canBoost: boolean): { volume: number; server: number } {
  if (canBoost || gain <= 0) return { volume: 10 ** (gain / 20), server: 0 }
  return { volume: 1, server: gain }
}
