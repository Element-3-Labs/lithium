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

/** Whether an episode counts as finished: past the point "Up next" shows. */
export function episodeDone(position: number, duration: number, creditsStart?: number): boolean {
  return duration > 0 && position >= upNextAt(duration, creditsStart)
}

/** How long a playing stream may load nothing more, with more to load, before its loading counts as stuck. */
export const LOAD_STUCK_MS = 20_000
/**
 * Seconds loaded ahead of the playing point below which a quiet load counts as stuck. Above it the
 * player has simply loaded enough for now: Apple's players stop loading for a while once they hold
 * a minute or more ahead.
 */
export const LOW_AHEAD_S = 30

/**
 * Watches a playing stream's loaded end. A request lost on the way (a proxy, a router) keeps Apple's
 * player waiting on it while the buffer plays out, minutes before anything says so: loading nothing
 * more for `LOAD_STUCK_MS`, with more to load and less than `LOW_AHEAD_S` left ahead, is that, and
 * the stream is opened again while what's loaded still plays.
 */
export function loadWatch(now: () => number = Date.now) {
  let end = 0
  let since = now()
  return {
    /** Starts over: a new stream, a seek, playing again after a pause. */
    reset() {
      end = 0
      since = now()
    },
    /** What's loaded (`loadedEnd`) of the stream's `streamEnd`, at playing point `position`, all in the stream's time; true when loading is stuck. */
    stuck(loadedEnd: number, streamEnd: number, position: number): boolean {
      if (loadedEnd > end + 0.01) {
        end = loadedEnd
        since = now()
      }
      return streamEnd - loadedEnd > 1 && loadedEnd - position < LOW_AHEAD_S && now() - since > LOAD_STUCK_MS
    },
  }
}
