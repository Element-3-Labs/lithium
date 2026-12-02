/** "312 days", "14 hours", "45 min": a whole collection's or a period's watch time. */
export function formatLong(seconds: number): string {
  const hours = seconds / 3600
  if (hours >= 48) return `${Math.round(hours / 24).toLocaleString('en-US')} days`
  if (hours >= 2) return `${Math.round(hours)} hours`
  return seconds > 0 && seconds < 60 ? 'under 1 min' : `${Math.round(seconds / 60)} min`
}

/** "3.5 h", "12 h", "25 min", "0 h": watch time on a chart axis or tooltip. */
export function formatHours(seconds: number): string {
  if (seconds > 0 && seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`
  const hours = seconds / 3600
  return `${hours < 10 && hours > 0 ? hours.toFixed(1).replace(/\.0$/, '') : Math.round(hours)} h`
}

/** "8.4 Mbps", "320 kbps" */
export function formatBitrate(bitsPerSecond: number): string {
  return bitsPerSecond >= 1_000_000 ? `${(bitsPerSecond / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bitsPerSecond / 1000)} kbps`
}

/** Whole percent of `total`, never NaN. */
export function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

/** "S01E02" */
export function episodeCode(season: number | null | undefined, episode: number | null | undefined): string {
  return season != null && episode != null ? `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}` : ''
}

/** A gauge's parts as fractions of its half circle, in order, capped at the whole. */
export function gaugeParts(values: number[], max: number): { from: number; to: number }[] {
  let at = 0
  return values.map((value) => {
    const size = max > 0 ? Math.max(0, value) / max : 0
    const from = at
    at = Math.min(1, at + size)
    return { from, to: at }
  })
}
