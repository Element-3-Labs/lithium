/**
 * The read-ahead cache's URLs (Apple TV `modules/read-ahead`, iPhone app `ReadAhead.swift`): a
 * converted stream plays from 127.0.0.1, where the next 10 minutes are kept loaded from the server.
 */

/** `http://host:port/path?q` → `http://127.0.0.1:<port>/<origin in hex>/path?q`; unchanged without a cache port. */
export function throughCache(url: string, cachePort: number): string {
  const match = /^(https?:\/\/[^/]+)(\/.*)?$/.exec(url)
  if (!cachePort || !match) return url
  const hex = Array.from(new TextEncoder().encode(match[1]), (b) => b.toString(16).padStart(2, '0')).join('')
  return `http://127.0.0.1:${cachePort}/${hex}${match[2] ?? '/'}`
}
