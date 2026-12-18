/** A torrent's magnet link: its info hash, its name and its trackers. */
export function magnetLink(infoHash: string, name: string, trackers: string[]): string {
  const params = [`xt=urn:btih:${infoHash}`, `dn=${encodeURIComponent(name)}`, ...trackers.map((t) => `tr=${encodeURIComponent(t)}`)]
  return `magnet:?${params.join('&')}`
}

type Counted = { size?: number | null; downloaded: number; download_speed: number; upload_speed: number; completed_at?: string | null; state: string }

/**
 * What a list of downloads adds up to: how many, their size, their speeds, and the seconds until
 * the unfinished ones are in at today's speed (null: nothing left, or nothing coming in).
 */
export function downloadTotals(list: Counted[]) {
  const sum = (pick: (d: Counted) => number) => list.reduce((total, d) => total + pick(d), 0)
  const down = sum((d) => d.download_speed)
  const left = sum((d) => (d.completed_at || d.state === 'failed' ? 0 : Math.max(0, (d.size ?? 0) - d.downloaded)))
  return { count: list.length, size: sum((d) => d.size ?? 0), down, up: sum((d) => d.upload_speed), seconds: left > 0 && down > 0 ? Math.ceil(left / down) : null }
}
