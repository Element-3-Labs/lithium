/** A torrent's magnet link: its info hash, its name and its trackers. */
export function magnetLink(infoHash: string, name: string, trackers: string[]): string {
  const params = [`xt=urn:btih:${infoHash}`, `dn=${encodeURIComponent(name)}`, ...trackers.map((t) => `tr=${encodeURIComponent(t)}`)]
  return `magnet:?${params.join('&')}`
}
