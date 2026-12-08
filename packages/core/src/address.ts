/**
 * A typed address with its scheme: kept if it has one, `https://` for a public domain name
 * (`lithium.example.com`), `http://` for the home network (an IP, `localhost`, `den`, `den.local`,
 * or any address with a port).
 */
export function withScheme(input: string): string {
  const text = input.trim()
  if (!text || /^[a-z][a-z\d+.-]*:\/\//i.test(text)) return text
  const host = text.split(/[/?#]/)[0] ?? ''
  const local =
    /:\d+$/.test(host) || // a port: a server reached directly
    !host.includes('.') ||
    host.startsWith('[') ||
    /^[\d.]+$/.test(host) ||
    /\.(local|lan|home|internal|localdomain|arpa)$/i.test(host)
  return `${local ? 'http' : 'https'}://${text}`
}

/** The server's base URL from what a person typed: `den.local` → `http://den.local:8730`, `media.example.com` → `https://media.example.com`. */
export function normalizeAddress(input: string): string | null {
  const text = withScheme(input)
  if (!text) return null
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
