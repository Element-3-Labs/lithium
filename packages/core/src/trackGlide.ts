/**
 * At another song, the seekbar goes from where it was to where the new song is, rather than jump. Kept
 * outside the bars: a song's bar may be drawn anew for the next one, twice while it loads.
 */

/** How long it takes (ms). */
export const TRACK_GLIDE = 300
/** A bar gone for longer than this (ms) starts where its song is. */
const GONE = 500

type Move = { song: string | number; /** Where the bar was last drawn (0 to 1). */ at: number; from: number; since: number; gone?: number }
const moves = new Map<string, Move>()

/**
 * Where to draw the bar of `place` (each bar has its own name) for `song`, which is at `fraction`; `moving` until it's there.
 * To call at each frame while it moves, and at each change.
 */
export function trackGlide(place: string, song: string | number, fraction: number, now: number): { at: number; moving: boolean } {
  let move = moves.get(place)
  if (!move || (move.gone != null && now - move.gone > GONE)) moves.set(place, (move = { song, at: fraction, from: fraction, since: -Infinity }))
  delete move.gone
  if (move.song !== song) Object.assign(move, { song, from: move.at, since: now })
  const t = Math.min(1, Math.max(0, (now - move.since) / TRACK_GLIDE))
  move.at = t < 1 ? move.from + (fraction - move.from) * t * t * (3 - 2 * t) : fraction
  return { at: move.at, moving: t < 1 }
}

/** The bar of `place` is taken away at `now` (undefined: it's there): the next one goes on from there, if it comes at once. */
export function leaveGlide(place: string, now: number | undefined) {
  const move = moves.get(place)
  if (move) move.gone = now
}

/** Drops the move: the bar is somewhere else, set by hand. */
export function endGlide(place: string) {
  const move = moves.get(place)
  if (move) move.since = -Infinity
}
