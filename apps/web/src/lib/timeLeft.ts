/** A count of things left, and when it was read. */
export type Sample = { at: number; left: number }

/** How far back the pace is measured: recent enough to follow a change of speed. */
const WINDOW_MS = 3 * 60_000
/** Before this much has been seen, there's no pace to tell. */
const MIN_SPAN_MS = 20_000

/**
 * Seconds until `samples` (oldest first) reach zero at the pace of the last few minutes; null
 * while there's too little to tell, or nothing moves.
 */
export function secondsLeft(samples: Sample[], now = Date.now()): number | null {
  const recent = samples.filter((s) => now - s.at <= WINDOW_MS)
  const first = recent[0]
  const last = recent.at(-1)
  if (!first || !last || last.at - first.at < MIN_SPAN_MS) return null
  const done = first.left - last.left
  if (done <= 0) return null
  return Math.round((last.left * (last.at - first.at)) / done / 1000)
}

/** "about 12 min left", "about 1 h 20 min left", "less than a minute left". */
export function timeLeftLabel(seconds: number): string {
  if (seconds < 60) return 'less than a minute left'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `about ${minutes} min left`
  const rest = minutes % 60
  return `about ${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''} left`
}
