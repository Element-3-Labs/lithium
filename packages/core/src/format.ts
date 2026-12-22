/** "2.1 TB", "640 MB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}

/** "1 movie", "1,204 movies" */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm}`
}

/** "1:02:05" or "4:07" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** A moment as a date and time in the person's language: "Dec 22, 2026, 06:42 PM", "22 déc. 2026, 18:42". */
export function formatDateTime(iso: string, locale?: string): string {
  return new Date(iso).toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** "4 min ago", "2 days ago" */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never'
  const minutes = Math.round((now - Date.parse(iso)) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return plural(Math.round(hours / 24), 'day') + ' ago'
}

/** 136 → "2 h 16 min"; 47 → "47 min" */
export function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes) return null
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

const SCORE_SOURCES: Record<string, string> = {
  tmdb: 'TMDB',
  tvmaze: 'TVmaze',
  imdb: 'IMDb',
  rotten_tomatoes: 'Rotten Tomatoes',
  metacritic: 'Metacritic',
}

/** { source: 'rotten_tomatoes', value: 88, max: 100 } → { source: 'Rotten Tomatoes', value: '88%' } */
export function formatScore(score: { source: string; value: number; max: number }): { source: string; value: string } {
  const source = SCORE_SOURCES[score.source] ?? score.source
  if (score.source === 'rotten_tomatoes') return { source, value: `${Math.round(score.value)}%` }
  if (score.max === 100) return { source, value: String(Math.round(score.value)) }
  return { source, value: score.value.toFixed(1) }
}

type Score = { source: string; value: number; max: number }

/** The Rotten Tomatoes score for a tile caption: "RT 88%", or null without one. */
export function rtCaption(scores: readonly Score[] | null | undefined): string | null {
  const rt = scores?.find((s) => s.source === 'rotten_tomatoes')
  return rt ? `RT ${Math.round(rt.value)}%` : null
}

/** `scores` then those of `more` whose source it lacks (the first source wins). */
export function mergeScores<T extends Score>(scores: readonly T[], more: readonly T[]): T[] {
  return [...scores, ...more.filter((m) => !scores.some((s) => s.source === m.source))]
}

/** 1_572_864 → "1.5 MB/s"; 0 → "" */
export function formatSpeed(bytesPerSecond: number): string {
  return bytesPerSecond > 0 ? `${formatBytes(bytesPerSecond)}/s` : ''
}

/** 4000 → "1 h 7 min left"; 90 → "2 min left" */
export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null) return ''
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `${formatRuntime(minutes)} left`
}
