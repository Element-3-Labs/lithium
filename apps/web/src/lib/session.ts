import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { mode } from './connection'
import { isDesktop, isOwnServer, startServer } from './desktop'
import { activeKey, api, entry, isAdminOf, legacyServer, patchServer, probeServer, putServer, servers } from './servers'
import { createStore } from './store'

type User = Schemas['User']

/** How each server answered when the device last checked: reachable or not. */
export const reachable = createStore<Record<string, boolean>>({})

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

/** Who is signed in on one server (`null`: signed out or refused). Throws when it can't be reached. */
async function whoAmI(key: string): Promise<User | null> {
  const { data, response } = await api(key).GET('/api/v1/me')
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
    putServer({ key: own.key, url: '', name: own.name, token: previous?.token ?? null, user: previous?.user ?? null })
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
    servers.get().map(async (server) => {
      try {
        return [server.key, true, await whoAmI(server.key)] as const
      } catch {
        return [server.key, false, null] as const
      }
    }),
  )
  for (const [key, ok, user] of results) if (ok) patchServer(key, { user })
  reachable.set(Object.fromEntries(results.map(([key, ok]) => [key, ok])))
  session.loaded.set(true)
}

/** Signs out of one server (default: the active one). The device forgets the token, not the server. */
export async function signOut(key = activeKey()) {
  if (!key) return
  await api(key).POST('/api/v1/auth/logout').catch(() => {})
  patchServer(key, { user: null, token: null })
}

/** Saves UI preferences on the active server; updates locally first so toggles feel instant. */
export async function updatePreferences(preferences: { advanced?: boolean; setup_dismissed?: boolean }) {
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

/** The user's "Advanced" preference (stored on the active server): reveals paths, ids and expert settings. */
export function useAdvanced(): [boolean, (advanced: boolean) => void] {
  const user = session.user.use()
  return [user?.advanced ?? false, (advanced) => void updatePreferences({ advanced })]
}

/** Servers where the person is owner or admin: what the Server menu lists. */
export function useAdministered() {
  const list = servers.use()
  return list.filter((s) => isAdminOf(s))
}
