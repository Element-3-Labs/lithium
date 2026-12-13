// A subtitle track's timing, as the players show and change it (web lib/subtitleTiming.ts, Apple TV's).

/** A press moves the subtitles this much (ms). */
export const NUDGE_MS = 100
/** Presses are saved once they stop for this long (ms). */
export const SAVE_AFTER_MS = 400
/** A sync answering within this (a timing already there) shows no notice (ms). */
export const SYNC_QUIET_MS = 300
/** How long the sync's outcome stays shown (ms). */
export const SYNC_OUTCOME_MS = 4000

/** Where a timing comes from, as the settings say it; `null`: none. */
export const timingSource = (source: 'synced' | 'hand' | 'unmatched' | null) =>
  source === 'synced' ? 'Synced to the voices' : source === 'hand' ? 'Set by hand' : source === 'unmatched' ? 'Couldn’t match the voices' : 'As the file has it'

/** The track's name in its URL (`x0`, `3`), what its timing is addressed by. */
export const trackName = (url: string) => url.split('?')[0]!.split('/').pop()!.replace(/\.vtt$/, '')

/** "+1.3 s", "−0.4 s", "0.0 s". */
export const offsetLabel = (ms: number) => `${ms > 0 ? '+' : ms < 0 ? '−' : ''}${(Math.abs(ms) / 1000).toFixed(1)} s`

/** The notice while a sync runs, and after it. */
export const syncNotice = (syncing: boolean, outcome: { source: string; offset_ms: number } | null) =>
  syncing ? 'Syncing subtitles to the voices…' : !outcome ? null : outcome.source === 'unmatched' ? 'Couldn’t match the subtitles to the voices' : `Subtitles synced to the voices (${offsetLabel(outcome.offset_ms)})`
