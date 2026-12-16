import type { Schemas } from '@lithium/api-client'
import { createClient, unwrap } from '@lithium/core'
import { mode } from './connection'
import { isDesktop, isOwnServer, startServer } from './desktop'
import { queue, remove as dropFromQueue } from './queue'
import { activeKey, api, entry, inUse, isAdminOf, legacyServer, patchServer, probeServer, putServer, servers } from './servers'
import { createStore } from './store'

export { reachable } from './reachability'

type User = Schemas['User']

/**
 * Session state. `user`/`serverName` are those of the active server (see `servers.ts`), so pages
 * written for one server keep working; `needsSetup` is the page's own server's (served mode).
 */
export const session = {
  user: {
    get: (): User | null => entry()?.user ?? null,
    set: (user: User | null) => {
      const key = activeKey()
      if (key) patchServer(key, { user })
    },
    use: (): User | null => {
      const list = servers.use()
      return list.find((s) => s.key === activeKey())?.user ?? null
    },
  },
  needsSetup: createStore<boolean | null>(null),
  loaded: createStore(false),
  serverName: {
    get: () => entry()?.name ?? '',
    set: (name: string) => {
      const key = activeKey()
      if (key) patchServer(key, { name })
    },
    use: () => {
      const list = servers.use()
      return list.find((s) => s.key === activeKey())?.name ?? ''
    },
  },
}

/**
 * Who is signed in on one server (`null`: signed out or refused). Throws when it can't be reached, or
 * doesn't answer in 8 s (a tunnel: the app starts anyway, its kept titles playable). The page's own
 * server just answered (it served the page) and has no stored sign-in to fall back on: it gets all
 * the time a slow link needs, instead of sending the person to sign in.
 */
async function whoAmI(key: string): Promise<User | null> {
  const own = servers.get().find((s) => s.key === key)?.url === ''
  const { data, response } = await api(key).GET('/api/v1/me', { signal: own ? undefined : AbortSignal.timeout(8000) })
  return response.ok ? (data ?? null) : null
}

/**
 * Finds every server: the page's own (served mode), the one older versions stored, and those the
 * person added. Checks each sign-in in parallel; an unreachable server keeps its entry.
 */
export async function loadSession(force = false) {
  if (session.loaded.get() && !force) return
  if (mode === 'served') {
    const own = await probeServer('')
    session.needsSetup.set(own.needsSetup)
    const previous = servers.get().find((s) => s.key === own.key)
    putServer({ key: own.key, url: '', name: own.name, token: previous?.token ?? null, user: previous?.user ?? null, disabled: previous?.disabled })
    // The page's own server comes first.
    servers.set((list) => [...list.filter((s) => s.url === ''), ...list.filter((s) => s.url !== '')])
  }
  const legacy = legacyServer()
  if (legacy) {
    try {
      const found = await probeServer(legacy.url)
      putServer({ key: found.key, url: legacy.url, name: found.name, token: legacy.token, user: null })
    } catch {
      // The old server is gone: nothing to migrate.
    }
  }
  // The desktop's own server starts with the app when this device uses it (on its last port, or a new one).
  const own = isDesktop ? servers.get().find((s) => isOwnServer(s.url)) : undefined
  if (own) {
    const url = await startServer().catch(() => null)
    if (url && url !== own.url) patchServer(own.key, { url })
  }
  const results = await Promise.all(
    servers.get().filter((s) => !s.disabled).map(async (server) => {
      try {
        return [server.key, true, await whoAmI(server.key)] as const
      } catch {
        return [server.key, false, null] as const
      }
    }),
  )
  // Each answer (or its absence) already went to the reachability store, through the API client.
  for (const [key, ok, user] of results) if (ok) patchServer(key, { user })
  session.loaded.set(true)
}

/** Turns a server off on this device (it keeps its sign-in), or on again (its sign-in is checked). */
export async function setServerEnabled(key: string, on: boolean) {
  patchServer(key, { disabled: !on })
  if (!on) {
    // Its songs leave the queue: they'd play on from it, then fail one after the other.
    dropFromQueue(queue.get()?.items.filter((song) => song.server === key).map((song) => song.key) ?? [])
    return
  }
  try {
    patchServer(key, { user: await whoAmI(key) })
  } catch {
    // Unreachable: it keeps its entry, like at startup.
  }
}

/** Signs out of one server (default: the active one). The device forgets the token, not the server. */
export async function signOut(key = activeKey()) {
  if (!key) return
  // Not through `api`: a server turned off here is signed out of too.
  const server = entry(key)
  if (server) await createClient(server.url, server.token).POST('/api/v1/auth/logout').catch(() => {})
  patchServer(key, { user: null, token: null })
}

/** Saves UI preferences on the active server; updates locally first so toggles feel instant. */
export async function updatePreferences(preferences: { setup_dismissed?: boolean }) {
  const user = session.user.get()
  if (user) session.user.set({ ...user, ...preferences })
  session.user.set(await unwrap(api().PATCH('/api/v1/me', { body: preferences })))
}

export const isAdmin = (user: User | null) => user?.role === 'owner' || user?.role === 'admin'

/** The signed-in user on the active server, and derived flags, for components. */
export function useSession() {
  const user = session.user.use()
  return {
    user,
    needsSetup: session.needsSetup.use(),
    serverName: session.serverName.use(),
    isAdmin: isAdmin(user),
  }
}

/** Servers where the person is owner or admin: what the Server menu lists. */
export function useAdministered() {
  const list = servers.use()
  return list.filter((s) => inUse(s) && isAdminOf(s))
}
