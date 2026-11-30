export type GuardState = {
  /** No server on this device yet (apps). */
  disconnected: boolean
  /** The page's own server has no owner yet (served mode). */
  needsSetup: boolean | null
  /** Signed in to at least one server. */
  signedIn: boolean
  /** Whether the person is owner or admin on server `key`. */
  adminOf: (key: string) => boolean
}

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
  // Signing in to another server (`/login?server=…`) is allowed while signed in elsewhere.
  if (path === '/login') return state.signedIn && !new URLSearchParams(search).has('server') ? '/' : null
  if (!state.signedIn) return PUBLIC.has(path) ? null : `/login?next=${encodeURIComponent(path + search)}`
  // Administration of one server: only its owners and admins.
  const admin = /^\/server\/([^/]+)(\/|$)/.exec(path)
  return admin && !state.adminOf(decodeURIComponent(admin[1]!)) ? '/' : null
}
