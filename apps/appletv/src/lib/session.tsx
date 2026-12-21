import type { ApiClient, Schemas } from '@lithium/api-client'
import { createClient as client, findHome, healthKey, unwrap } from '@lithium/core'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { canTurnOff, entryFor, inUse, parseServers, patchServer, putServer, removeServer, type ServerEntry, serialize, signingInto, tokenKey } from './servers'
import { setDownMessage } from './downMessages'
import { storage } from './storage'
import { testSignIn } from './testSignIn'

type User = Schemas['User']

/**
 * One server's session, as a page sees it: the primary server's (the first in use), or inside a
 * `ServerScope` the server that page or tile is about (a library, a title's copy, what plays).
 */
export interface Session {
  /** False until saved values are read. */
  ready: boolean
  server: string | null
  serverName: string | null
  /** The server's public key, which names it in title, library and people addresses. */
  key: string
  token: string | null
  user: User | null
  api: ApiClient
  /** Adopts a session from the profile picker. */
  adopt: (session: Schemas['Session']) => Promise<void>
  /** The person as the server answers after a change (PATCH /me). */
  setUser: (user: User) => void
  signOut: () => Promise<void>
}

/** Every server this TV knows (web lib/servers.ts), and what changes them. */
export interface Servers {
  ready: boolean
  /** Every server, signed in or not, in the order they were added. */
  all: ServerEntry[]
  /** The servers the app reads from: signed in and turned on. */
  inUse: ServerEntry[]
  /** Server `key`'s API client (an unknown key: the primary server's). */
  apiFor: (key: string | null | undefined) => ApiClient
  /** The server being signed in to (just added, or signed out of); null when none. */
  signingIn: ServerEntry | null
  /** Adds a server (or finds it again) and makes it the one to sign in to. */
  add: (server: { url: string; name: string; key: string }) => void
  /** Signs in to `signingIn`. */
  signIn: (username: string, password: string) => Promise<void>
  /** Makes server `key` the one to sign in to again. */
  signInAgain: (key: string) => void
  /** Leaves the sign-in without signing in (the server stays, signed out). */
  stopSigningIn: () => void
  signOutOf: (key: string) => Promise<void>
  /** Forgets a server and its sign-in on this TV. */
  remove: (key: string) => Promise<void>
  setEnabled: (key: string, on: boolean) => void
  canTurnOff: (key: string) => boolean
}

type Registry = Servers & { session: (key: string | null) => Session }
const ServersContext = createContext<Registry | null>(null)
/** The server a part of the screen is about (`ServerScope`); null: the primary one. */
const ScopeContext = createContext<string | null>(null)

export const DEVICE_NAME = Platform.isTV ? (Platform.OS === 'ios' ? 'Apple TV' : 'Android TV') : Platform.OS === 'web' ? 'Lithium desktop' : 'Lithium app'

const LIST = 'servers'
/** The single server of earlier versions, moved into the list once. */
const LEGACY = ['server', 'serverName', 'token'] as const

/** `/health` of the server at `url`, or null when none answers. */
const health = (url: string) => unwrap(client(url).GET('/api/v1/health')).catch(() => null)

/** The kept servers with their tokens; else the server of earlier versions, else the simulator's test sign-in. */
async function loadKept(): Promise<{ list: Omit<ServerEntry, 'user'>[]; moved: boolean }> {
  // An unreadable store (e.g. no keychain entitlement) starts with no server instead of on a spinner forever.
  const kept = parseServers(await storage.get(LIST).catch(() => null))
  if (kept.length) {
    const tokens = await Promise.all(kept.map((s) => storage.get(tokenKey(s.key)).catch(() => null)))
    return { list: kept.map((s, i) => ({ ...s, token: tokens[i] ?? null })), moved: false }
  }
  const [url, name, token] = await Promise.all(LEGACY.map((k) => storage.get(k))).catch(() => [null, null, null] as const)
  const from = url ? [{ url, name: name ?? '', token }] : testSignIn().map((t) => ({ url: t.server, name: '', token: t.token }))
  if (!from.length) return { list: [], moved: false }
  // Its key comes from the server; one that doesn't answer is named by its address until it does.
  const list = await Promise.all(
    from.map(async (f) => {
      const found = await health(f.url)
      return { key: found?.public_key ?? f.url, url: f.url, name: found?.server_name ?? f.name, token: f.token }
    }),
  )
  return { list, moved: true }
}

/** Server `s` moved to its home address when it answers there, or back to the given one (core `findHome`). */
async function atHome<T extends Omit<ServerEntry, 'user'>>(s: T): Promise<T> {
  if (!s.token || s.disabled) return s
  const ask = () => unwrap(client(s.url, s.token).GET('/api/v1/cast/lan')).then((r) => r.url ?? null)
  const change = await findHome(s, ask, (base) => healthKey(base))
  return change ? { ...s, ...change } : s
}

/**
 * Who we are on server `s` (a refused token signs out of it), and its name now (it may have been
 * renamed); first named by its key if it was kept by its address.
 */
async function check(s: Omit<ServerEntry, 'user'>): Promise<ServerEntry> {
  const entry: ServerEntry = { ...s, user: null }
  const found = await health(entry.url)
  if (found && entry.key === entry.url) entry.key = found.public_key
  if (found && found.public_key === entry.key) entry.name = found.server_name
  if (entry.token && !entry.disabled) {
    try {
      entry.user = await unwrap(client(entry.url, entry.token).GET('/api/v1/me'))
    } catch (e) {
      // Not answering keeps the sign-in: the server's pages say it's down.
      if ((e as { status?: number }).status === 401) entry.token = null
    }
  }
  return entry
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [list, setList] = useState<ServerEntry[]>([])
  const [adding, setAdding] = useState<string | null>(null)
  const latest = useRef(list)
  latest.current = list

  useEffect(() => {
    void (async () => {
      const { list: kept, moved } = await loadKept()
      // At home first, so the sign-in is checked where the app will reach the server.
      const loaded = await Promise.all(kept.map((s) => atHome(s).then(check)))
      // Tokens follow a server's new key, and go when refused.
      const changed = loaded.filter((s, i) => moved || s.key !== kept[i]!.key || s.token !== kept[i]!.token)
      await Promise.all(
        changed.flatMap((s) => {
          const was = kept[loaded.indexOf(s)]!
          return [was.key !== s.key || !s.token ? storage.remove(tokenKey(was.key)) : null, s.token ? storage.set(tokenKey(s.key), s.token) : null]
        }),
      ).catch(() => {})
      if (moved) await Promise.all(LEGACY.map((k) => storage.remove(k))).catch(() => {})
      setList(loaded)
      setReady(true)
    })()
  }, [])

  // Back in front (maybe on another network): each server is checked at its home address again.
  useEffect(() => {
    if (!ready) return
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      for (const s of latest.current) {
        void atHome(s).then((next) => {
          if (next !== s) setList((now) => patchServer(now, s.key, { url: next.url, address: next.address, home: next.home }))
        })
      }
    })
    return () => listener.remove()
  }, [ready])

  // The list is kept on every change (tokens are written where they change).
  useEffect(() => {
    if (ready) void storage.set(LIST, serialize(list)).catch(() => {})
  }, [list, ready])

  // Each answering server's message for when it's down, kept for when it is (Settings → Servers).
  useEffect(() => {
    for (const s of list) if (s.user) void setDownMessage(s.key, (s.user as Schemas['Me']).unavailable_message)
  }, [list])

  /** Clients by key, made again only when the address or token changes (pages reload on a new client). */
  const clients = useRef(new Map<string, { url: string; token: string | null; api: ApiClient }>())
  const apiOf = useCallback((s: ServerEntry | null): ApiClient => {
    const id = s?.key ?? ''
    const url = s?.url ?? ''
    const token = s?.token ?? null
    const had = clients.current.get(id)
    if (had && had.url === url && had.token === token) return had.api
    const api = client(url, token)
    clients.current.set(id, { url, token, api })
    return api
  }, [])

  /** Stable: pages keep it in their effects' dependencies, and it always reads the current list. */
  const apiFor = useCallback((key: string | null | undefined) => apiOf(entryFor(latest.current, key)), [apiOf])

  const signOutOf = useCallback(async (key: string) => {
    const s = latest.current.find((e) => e.key === key)
    if (s?.token) void client(s.url, s.token).POST('/api/v1/auth/logout').catch(() => {})
    await storage.remove(tokenKey(key)).catch(() => {})
    setList((now) => patchServer(now, key, { token: null, user: null }))
  }, [])

  const adoptOn = useCallback(async (key: string, session: Schemas['Session']) => {
    await storage.set(tokenKey(key), session.token)
    setList((now) => patchServer(now, key, { token: session.token, user: session.user, disabled: false }))
  }, [])

  const value = useMemo((): Registry => {
    const sessions = new Map<string, Session>()
    const session = (key: string | null): Session => {
      const s = entryFor(list, key)
      const id = s?.key ?? ''
      let found = sessions.get(id)
      if (!found) {
        found = {
          ready,
          server: s?.url ?? null,
          serverName: s?.name || null,
          key: id,
          token: s && !s.disabled ? s.token : null,
          user: s?.user ?? null,
          api: apiOf(s),
          adopt: (next) => adoptOn(id, next),
          setUser: (user) => setList((now) => patchServer(now, id, { user })),
          signOut: () => signOutOf(id),
        }
        sessions.set(id, found)
      }
      return found
    }
    return {
      ready,
      all: list,
      inUse: list.filter(inUse),
      apiFor,
      signingIn: signingInto(list, adding),
      add: ({ url, name, key }) => {
        setList((now) => {
          const had = now.find((s) => s.key === key)
          return putServer(now, { key, url, name, token: had?.token ?? null, user: had?.user ?? null, disabled: had?.disabled })
        })
        setAdding(key)
      },
      signIn: async (username, password) => {
        const target = signingInto(latest.current, adding)
        if (!target) throw new Error('Add a server first.')
        const session = await unwrap(client(target.url).POST('/api/v1/auth/login', { body: { username, password, device_name: DEVICE_NAME } }))
        await adoptOn(target.key, session)
        setAdding(null)
      },
      signInAgain: setAdding,
      stopSigningIn: () => setAdding(null),
      signOutOf,
      remove: async (key) => {
        await signOutOf(key)
        clients.current.delete(key)
        setList((now) => removeServer(now, key))
        setAdding((now) => (now === key ? null : now))
      },
      setEnabled: (key, on) => setList((now) => (on || canTurnOff(now, key) ? patchServer(now, key, { disabled: !on }) : now)),
      canTurnOff: (key) => canTurnOff(list, key),
      session,
    }
  }, [list, ready, adding, apiOf, apiFor, adoptOn, signOutOf])

  return <ServersContext.Provider value={value}>{children}</ServersContext.Provider>
}

function useRegistry(): Registry {
  const servers = useContext(ServersContext)
  if (!servers) throw new Error('useSession outside SessionProvider')
  return servers
}

/** The session of the server this part of the screen is about (`ServerScope`), else the primary server's. */
export function useSession(): Session {
  const scope = useContext(ScopeContext)
  return useRegistry().session(scope)
}

/** Every server, and what changes them. */
export function useServers(): Servers {
  return useRegistry()
}

/** Makes `server` (a key) the one `useSession()` gives inside: a page or tile about that server. */
export function ServerScope({ server, children }: { server: string | null | undefined; children: ReactNode }) {
  return <ScopeContext.Provider value={server || null}>{children}</ScopeContext.Provider>
}
