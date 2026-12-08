/** Seconds left to play. */
export function remaining(position: number, duration: number): number {
  return Math.max(0, duration - position)
}

/** The clock time playback ends, in the locale's short time ("22:41"). */
export function endsAt(now: Date, position: number, duration: number, locale?: string): string {
  const end = new Date(now.getTime() + remaining(position, duration) * 1000)
  return end.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

/**
 * The media element's buffered ranges (element time) as fractions of the file's duration: the
 * element's time starts at the session's `offset` in the file.
 */
export function bufferedRanges(buffered: { start: number; end: number }[], offset: number, duration: number): { start: number; end: number }[] {
  if (duration <= 0) return []
  const clamp = (t: number) => Math.min(1, Math.max(0, (offset + t) / duration))
  return buffered.map((r) => ({ start: clamp(r.start), end: clamp(r.end) })).filter((r) => r.end > r.start)
}

/**
 * When "Up next" shows: at the credits when known, else 30 s before the end; for short clips, not
 * before 80% of the way.
 */
export function upNextAt(duration: number, creditsStart?: number): number {
  return creditsStart ?? Math.max(duration - 30, duration * 0.8)
}

/** A thumbnail sheet layout, as `GET /files/{id}/thumbnails` returns it. */
export type ThumbnailLayout = { interval: number; width: number; height: number; columns: number; rows: number; count: number; sheets: string[] }

/** Where the tile for `seconds` is: its sheet URL and its column and row on that sheet. */
export function tileAt(layout: ThumbnailLayout, seconds: number): { sheet: string; column: number; row: number } | null {
  const perSheet = layout.columns * layout.rows
  const index = Math.min(layout.count - 1, Math.max(0, Math.floor(seconds / layout.interval)))
  const sheet = layout.sheets[Math.floor(index / perSheet)]
  if (!sheet || index < 0) return null
  const onSheet = index % perSheet
  return { sheet, column: onSheet % layout.columns, row: Math.floor(onSheet / layout.columns) }
}
