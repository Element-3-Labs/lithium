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

/** Where a wanted title's or episode's download is (the server's `WantedDownload`). */
export type WantedDownloadLine = { stage: string; progress: number; library_name?: string | null }

/** One short line on where a wanted title or episode is: looking, downloading, adding to its library, or in it. */
export function wantedLine(t: { status: string; monitored: boolean; download?: WantedDownloadLine | null }, library?: string | null): string {
  const d = t.download
  if (d) {
    const to = d.library_name || library
    const pct = `${Math.floor(d.progress * 100)}%`
    switch (d.stage) {
      case 'queued':
        return 'Waiting its turn'
      case 'paused':
        return `Paused at ${pct}`
      case 'stalled':
        return `Stalled at ${pct}, no peers`
      case 'importing':
        return to ? `Downloaded, adding to ${to}` : 'Downloaded, adding to the library'
      case 'import_failed':
        return to ? `Couldn’t add to ${to}` : 'Couldn’t add to the library'
      default:
        return `Downloading ${pct}`
    }
  }
  const here = library ? `In ${library}` : 'In the library'
  switch (t.status) {
    case 'missing':
      return t.monitored ? 'Looking for a release' : 'Not wanted for now'
    case 'downloading':
      return 'Downloading'
    case 'upgradable':
      return `${here}, looking for better`
    default:
      return here
  }
}
