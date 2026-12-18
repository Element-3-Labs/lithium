export type GuardState = {
  /** No server on this device yet (apps). */
  disconnected: boolean
  /** The page's own server has no owner yet (served mode). */
  needsSetup: boolean | null
  /** Signed in to at least one server. */
  signedIn: boolean
  /** Whether the person is owner or admin on server `key`. */
  adminOf: (key: string) => boolean
  /** An app (not a server's own page): signed out of every server, it stays, on its servers. */
  app?: boolean
}

/** Where an app signed out of every server may still go. */
const SIGNED_OUT_APP = new Set(['/settings/servers'])

/** Pages anyone may open. */
const PUBLIC = new Set(['/login', '/setup', '/connect'])

/** Where a navigation to `path` (with `search`) must go instead, or `null` to allow it. */
export function guard(path: string, search: string, state: GuardState): string | null {
  if (path.length > 1 && path.endsWith('/')) return path.replace(/\/+$/, '') + search
  if (state.disconnected) return path === '/connect' ? null : '/connect'
  if (path === '/connect') return null
  if (state.needsSetup) return path === '/setup' ? null : '/setup'
  // Setup is finished, but the wizard may still be completing its later steps while signed in.
  if (path === '/setup') return state.signedIn ? null : '/login'
  // Invite links work signed in or out; the code is the authorization.
  if (path.startsWith('/join/')) return null
  // Signing in to another server (`/login?server=…`) is allowed while signed in elsewhere. Signed in,
  // the sign-in page goes where it was asked to (`next`), as the page itself does once signed in.
  if (path === '/login') {
    const query = new URLSearchParams(search)
    if (!state.signedIn || query.has('server')) return null
    const next = query.get('next')
    return next?.startsWith('/') && !next.startsWith('//') ? next : '/'
  }
  if (!state.signedIn) {
    if (PUBLIC.has(path)) return null
    // An app keeps its servers when signed out of them all: back in from there.
    if (state.app) return SIGNED_OUT_APP.has(path) ? null : '/settings/servers'
    return `/login?next=${encodeURIComponent(path + search)}`
  }
  // Administration of one server: only its owners and admins.
  const admin = /^\/server\/([^/]+)(\/|$)/.exec(path)
  return admin && !state.adminOf(decodeURIComponent(admin[1]!)) ? '/' : null
}
