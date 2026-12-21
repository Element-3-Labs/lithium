/**
 * Links to a page of a server, to send to someone: `https://lithium.stream/open#<page address>`. The Lithium
 * app opens them where it's installed, a browser goes on to the server. What follows `#` never reaches
 * lithium.stream.
 */

export const OPEN_URL = 'https://lithium.stream/open'

/** The pages a link may open: those that name their server's key. */
const PAGES = /^\/(title\/s-[^/]+|(people|playlists|collections)\/[^/]+\/[^/]+)\/?$/

function privateIp(host: string): boolean {
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a === 0
  }
  const v6 = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (!v6.includes(':')) return false
  return v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)
}

/**
 * The server's address when people outside the home can reach it, else null: no local name
 * (`localhost`, `den`, `den.local`…) and no private IP.
 * shortcut: judged by the address alone (a public IP behind a firewall passes); a real test needs a check from outside.
 */
export function publicAddress(address: string): string | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  if (privateIp(host)) return null
  if (!host.startsWith('[') && !/^[\d.]+$/.test(host) && (!host.includes('.') || /\.(local|lan|home|internal|localdomain|arpa|localhost)$/.test(host))) return null
  return url.origin + url.pathname.replace(/\/+$/, '')
}

/** The link to `path` (a page of the app) on the server at `address`. */
export function shareLink(address: string, path: string): string {
  return `${OPEN_URL}#${address.replace(/\/+$/, '')}${path}`
}

/** The same page for the apps' own scheme (the desktop and Android apps): what lithium.stream/open hands them. */
export function appLink(page: string): string {
  return `lithium://open?to=${encodeURIComponent(page)}`
}

/** The page a link opens: its server's address and the app's path, or null when it isn't a Lithium page link. */
export function parseShareLink(href: string): { address: string; path: string } | null {
  let target = href.trim()
  if (target.startsWith(OPEN_URL)) target = target.slice(target.indexOf('#') + 1)
  else if (target.startsWith('lithium://open?')) target = new URLSearchParams(target.slice(target.indexOf('?'))).get('to') ?? ''
  let url: URL
  try {
    url = new URL(target)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null
  const at = url.pathname.search(/\/(title|people|playlists|collections)\//)
  if (at < 0) return null
  const path = url.pathname.slice(at)
  if (!PAGES.test(path)) return null
  return { address: url.origin + url.pathname.slice(0, at), path }
}

/** The server key a page path names (`/title/s-<key>-<id>`, `/people/<key>/<id>`…). */
export function pathServer(path: string): string | null {
  const title = /^\/title\/s-(.+)-\d+\/?$/.exec(path)
  if (title) return decodeURIComponent(title[1] ?? '')
  const other = /^\/(people|playlists|collections)\/([^/]+)\//.exec(path)
  return other ? decodeURIComponent(other[2] ?? '') : null
}
