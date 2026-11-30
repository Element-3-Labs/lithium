/** The server's base URL from what a person typed: `den.local` → `http://den.local:8730`. */
export function normalizeAddress(input: string): string | null {
  let text = input.trim()
  if (!text) return null
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (!url.hostname) return null
  const port = url.port || (url.protocol === 'http:' && !/:\d+$/.test(url.host) ? '8730' : '')
  return `${url.protocol}//${url.hostname.includes(':') ? `[${url.hostname}]` : url.hostname}${port ? `:${port}` : ''}`
}

/** An absolute URL for a server path (`/api/v1/…`). */
export function absolute(server: string, path: string): string {
  return /^https?:\/\//.test(path) ? path : `${server}${path}`
}
