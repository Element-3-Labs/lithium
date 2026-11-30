/** A smaller TMDB rendition (posters are stored at their original size). Other URLs are left as they are. */
export function providerImage(url: string | null | undefined, width = 342): string | undefined {
  return url?.replace('/t/p/original/', `/t/p/w${width}/`)
}

/** "S01E02" */
export function episodeCode(season: number | null | undefined, episode?: number | null): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return episode == null ? `Season ${season ?? 0}` : `S${pad(season ?? 0)}E${pad(episode)}`
}

/** `YYYY-MM-DD` of a local date. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The day `n` days after `day` (`YYYY-MM-DD`). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return isoDay(new Date(y!, m! - 1, d! + n))
}

/** The Monday of the week holding `day`. */
export function weekStart(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const weekday = new Date(y!, m! - 1, d!).getDay()
  return addDays(day, -((weekday + 6) % 7))
}
