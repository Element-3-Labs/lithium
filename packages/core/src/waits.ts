/**
 * A player's waits for data, reported to the server (`POST /api/v1/playback/{session}/waits`): the
 * server logs them, so a spinner leaves a line on the Logs page. Shared by the web and Apple TV players.
 */

export type WaitKind = 'start' | 'seek' | 'stall'

export type WaitReport = {
  kind: WaitKind
  waited_ms: number
  position: number
  ahead: number
  held?: number | null
  reopened?: boolean
  cache_failed?: number
  cache_idle_ms?: number
}

/** A wait in progress: when it began, and what the player had then. */
export type Wait = { since: number; kind: WaitKind; position: number; ahead: number; held?: number | null }

/** Starts and seeks shorter than this aren't worth a line; every stall is. */
export const REPORTED_WAIT_MS = 1000

/** Why the player waits: before its first picture, after a seek, or out of data while playing. */
export const waitKind = (started: boolean, seeking: boolean): WaitKind => (!started ? 'start' : seeking ? 'seek' : 'stall')

/** Seconds loaded past `position`, in the loaded range that holds it (0 if none does). */
export function aheadOf(ranges: { start: number; end: number }[], position: number): number {
  const range = ranges.find((r) => r.start <= position + 0.5 && position <= r.end)
  return range ? Math.max(0, range.end - position) : 0
}

/** The report for a wait that ended at `now`, or null when it's too short to send. */
export function endWait(wait: Wait, now: number, reopened = false): WaitReport | null {
  const waited_ms = Math.max(0, Math.round(now - wait.since))
  if (wait.kind !== 'stall' && waited_ms < REPORTED_WAIT_MS && !reopened) return null
  const round = (n: number) => Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * 10) / 10
  return {
    kind: wait.kind,
    waited_ms,
    position: round(wait.position),
    ahead: round(wait.ahead),
    held: wait.held == null ? null : round(wait.held),
    reopened,
  }
}
