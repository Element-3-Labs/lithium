// How a player rides out a bad network, the same on every app: it retries with growing waits while
// what it has buffered plays, gives up only after a long while, and lowers the quality (when the
// person left it on Auto) once the connection can't keep up.

import { qualities } from './player'

/** How long a player keeps trying to reach the server before it shows an error. */
export const GIVE_UP_MS = 5 * 60_000
/**
 * How long the server must stay out of reach before a player says "Reconnecting…". Anything shorter,
 * or a server that answers (a stream opened again), shows the plain spinner: nothing to alarm anyone.
 */
export const RECONNECT_SHOWN_MS = 5000
/** How long data may be missing before the player acts (checks the server, or reopens). */
export const STALL_MS = 3000

/** The wait before retry `attempt` (0-based): 1, 2, 4, 8, 16, then 30 s. */
export function retryDelay(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt))
}

/**
 * The wait before opening the stream again, after `failed` streams in a row that never played: none
 * the first time, then growing (one opened again every second never gets to play either).
 */
export const reopenDelay = (failed: number) => (failed > 0 ? retryDelay(failed - 1) : 0)
/** Whether the next stream goes through the read-ahead cache: not after two in a row that never played (it may be the cache that fails). */
export const cacheTrusted = (failed: number) => failed < 2

/** Seconds held on the device from which a waiting player has no reason to wait: the fault is on the device. */
const HELD_ENOUGH_S = 3
/** Seconds a player waits for data that isn't on the device before the stream is opened again. */
const WAIT_S = 8
/**
 * A player waiting for data, asked each second with the seconds `held` past the position: `player`
 * when it doesn't play what the device has held for 3 s, `server` after 8 s in all, else null.
 */
export function waitWatch() {
  let waited = 0
  let ready = 0
  return (held: number): 'player' | 'server' | null => {
    waited++
    ready = held > HELD_ENOUGH_S ? ready + 1 : 0
    return ready >= STALL_MS / 1000 ? 'player' : waited >= WAIT_S ? 'server' : null
  }
}

/** A clock that stands still this long while it should play is a wait, whatever the player says. */
export const FROZEN_MS = 1500
/**
 * Whether a skip asked at `since`, from `from` to `to`, is done, with the player's clock at `t`.
 * Until then the clock says where it was, and going by it would undo the skip if the stream is
 * opened again meanwhile. Given up after 15 s.
 */
export function skipLanded(skip: { from: number; to: number; since: number }, t: number, now: number): boolean {
  if (Math.abs(t - skip.to) <= 2 || now - skip.since > 15_000) return true
  return t < skip.from - 1 || t > skip.from + 12
}

/** Seconds of a lost stream still held when a new one is opened: enough to have it ready before they run out. */
export const REOPEN_HELD_S = 15
/** The server no longer has the stream: whether to open a new one now, with `held` seconds that still play and `left` until the end. */
export const reopenNow = (held: number, left: number) => held <= REOPEN_HELD_S && held < left - 2

/** What to do with a failure while playing from the server. */
export type Failure = 'network' | 'gone' | 'decode'
/**
 * What a failure means: `gone` (the server no longer knows the session: open a new one at once),
 * `decode` (the data can't be read here: convert instead), else `network` (wait and retry).
 */
export function failureKind({ status, mediaError }: { status?: number; mediaError?: number }): Failure {
  if (status === 404 || status === 410) return 'gone'
  // MEDIA_ERR_DECODE (3) and MEDIA_ERR_SRC_NOT_SUPPORTED (4), when not caused by the network.
  if (mediaError === 3 || mediaError === 4) return 'decode'
  return 'network'
}

/** Whether a request worth retrying failed: no answer (status 0), a timeout, or the server busy or down. */
export function retryable(status: number | undefined): boolean {
  return status == null || status === 0 || status === 408 || status === 429 || status >= 500
}

/** Stalls (each a time in ms) within this window that call for a lower quality. */
export const SLOW_WINDOW_MS = 30_000
export const SLOW_STALLS = 2
/** A stall this long, alone, calls for one too. */
export const LONG_STALL_MS = 4000
/** Steady this long (no stall) at a measured speed well above the next quality up: back up. */
export const STEADY_MS = 120_000

/** The qualities from best to lowest, as bitrates (null: the original). */
const ladder = qualities.map((q) => q.value)

/**
 * The quality to switch down to, when the person left it on Auto and the connection can't keep up;
 * null when no change (already the lowest). `current`: the playing cap (null: original);
 * `bitrate`: the original's bitrate; `measured`: the speed seen, in bits/s (0 when unknown).
 */
export function lowerQuality(current: number | null, bitrate: number, measured: number): number | null | undefined {
  const playing = current ?? bitrate
  const lower = ladder.filter((v): v is number => v != null && v < playing)
  if (!lower.length) return undefined
  // Speed unknown: one step down. Known: the best that fits with room to spare, else the lowest.
  if (measured <= 0) return Math.max(...lower)
  const fits = lower.filter((v) => v * 1.3 <= measured)
  return fits.length ? Math.max(...fits) : Math.min(...lower)
}

/** One step up from `current` when the measured speed carries it with room to spare; undefined otherwise. */
export function higherQuality(current: number | null, bitrate: number, measured: number): number | null | undefined {
  if (current == null || measured <= 0) return undefined
  // Caps at or above the original are the original itself.
  const steps = ladder.map((v) => (v == null || v >= bitrate ? bitrate : v)).filter((v) => v > current)
  if (!steps.length) return undefined
  const next = Math.min(...steps)
  if (next * 1.5 > measured) return undefined
  return next >= bitrate ? null : next
}

/** Whether these stall times (ms, oldest first) and the current one's length call for a lower quality. */
export function tooSlow(stalls: number[], now: number, ongoingMs = 0): boolean {
  return ongoingMs >= LONG_STALL_MS || stalls.filter((t) => now - t <= SLOW_WINDOW_MS).length >= SLOW_STALLS
}

/** Progress made without the server, kept until it can be sent (`played_at`, `played_seconds`). */
export type PendingPlay = { position: number; duration: number; playedAt: string; seconds: number; lastPosition: number; lastAt: number }

/**
 * The record after one more report the server didn't get: the position, and the seconds played,
 * grown by how far the position moved forward, at most the time that passed (seeking isn't watching).
 */
export function pendingPlay(had: PendingPlay | undefined, position: number, duration: number, now: number): PendingPlay {
  const elapsed = had ? (now - had.lastAt) / 1000 : 0
  const played = had ? Math.min(Math.max(position - had.lastPosition, 0), elapsed + 5) : 0
  return { position, duration, playedAt: new Date(now).toISOString(), seconds: (had?.seconds ?? 0) + played, lastPosition: position, lastAt: now }
}
