import type { Schemas } from '@lithium/api-client'
import { type ApiClient, createClient, normalizeAddress } from '@lithium/core'
import { recordRequest } from './diagnosticsLog'
import { ensureLocalNetwork, isLocalAddress, localNetwork } from './localNetwork'
import { markReachable } from './reachability'
import { createStore } from './store'

type User = Schemas['User']

/**
 * A server this device is signed in to (or was). `url` is `''` for the server that serves this
 * page (served mode: its session cookie, `token: null`); other servers use a device token.
 */
export type ServerEntry = {
  /** The server's public key: stable across address changes. */
  key: string
  url: string
  name: string
  token: string | null
  /** The signed-in account on that server; `null` until (or after) signing in. */
  user: User | null
  /** Turned off on this device: still signed in, but nothing reads from it until it's turned on. */
  disabled?: boolean
  /** The address the person gave, while `url` is the server's home address (`lib/homeAddress.ts`). */
  address?: string
  /** The server's address on the home network, last learned. */
  home?: string
}

/** A server the app uses: signed in and not turned off. */
export const inUse = (s: ServerEntry): s is ServerEntry & { user: User } => !!s.user && !s.disabled

const STORE = 'lithium-servers'
/** The single-server keys of earlier versions, migrated into the list once. */
const LEGACY = { server: 'lithium-server', token: 'lithium-token' }

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private mode: the list lasts until the page closes.
  }
}

function load(): ServerEntry[] {
  try {
    const stored = JSON.parse(read(STORE) ?? '[]') as ServerEntry[]
    if (Array.isArray(stored)) return stored.filter((s) => typeof s.key === 'string' && typeof s.url === 'string')
  } catch {
    // A damaged list starts empty.
  }
  return []
}

/** Every server on this device, in the order they were added (the page's own server first). */
export const servers = createStore<ServerEntry[]>(load())

function save() {
  // The page's own server is found again at each load; it's stored only when it carries a token
  // (linked from another device), which this browser has no cookie for. Who is signed in is kept too:
  // an app started out of the server's reach (a tunnel) stays signed in, its kept titles at hand,
  // until the server says otherwise.
  // The address kept is the one the person gave: the home address is checked again at each start.
  const kept = servers.get().filter((s) => s.url !== '' || s.token).map(({ address, ...s }) => ({ ...s, url: address ?? s.url }))
  write(STORE, JSON.stringify(kept))
}

/** Old single-server storage (address + token) becomes the first entry; its key is filled in on load. */
export function legacyServer(): { url: string; token: string | null } | null {
  const url = read(LEGACY.server)
  if (!url) return null
  const token = read(LEGACY.token)
  write(LEGACY.server, null)
  write(LEGACY.token, null)
  return { url, token }
}

// ---------- a page's reads end with the page ----------

/** Reads only a page uses, some slow (home rows, grids, search, stats): leaving the page cancels them. */
const PAGE_READS = /\/api\/v1\/(home|items\/presence|items\/present|calendar(\/discover)?|discover\/search|search(\/everything)?|libraries\/\d+\/items(\/index)?|stats(\/[a-z]+)?)$/
let page = new AbortController()

/** Cancels the reads of the page being left, so they don't hold the server's connections (a browser opens 6 at most). */
export function leavePage() {
  page.abort()
  page = new AbortController()
}

/** Whether `url` is one of a page's own reads. */
export const isPageRead = (url: string) => PAGE_READS.test(new URL(url, location.origin).pathname)

/**
 * Fetch with page reads tied to the page: a cancelled one never settles (nothing is left to show it).
 * Failed and slow calls go to the diagnostics, with the server's request id.
 */
export const pageFetch: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  const started = performance.now()
  const signal = isPageRead(url) ? page.signal : undefined
  return fetch(input, signal ? { ...init, signal } : init).then(
    (response) => {
      recordRequest({ method, url, status: response.status, ms: performance.now() - started, requestId: response.headers.get('x-request-id') })
      return response
    },
    (e: unknown) => {
      if (signal?.aborted) return new Promise<Response>(() => {})
      if (!(e instanceof DOMException && e.name === 'AbortError')) recordRequest({ method, url, status: 0, ms: performance.now() - started, error: String(e) })
      return Promise.reject(e)
    },
  )
}

/**
 * {@link pageFetch} that tells the reachability store how server `key` answered: any answer means up.
 * A server turned off on this device is sent nothing, whoever asks.
 */
const reportingFetch =
  (key: string): typeof fetch =>
  (input, init) => {
    const server = servers.get().find((s) => s.key === key)
    if (server?.disabled) return Promise.reject(new Error(`${server.name || 'This server'} is turned off on this device.`))
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    // Android 17: a server at home is reached once the app may use the local network (asked the first time).
    const allowed = isLocalAddress(url) ? ensureLocalNetwork() : Promise.resolve(true)
    return allowed.then((ok) => {
      if (ok) return answered(key, input, init)
      markReachable(key, false)
      return Promise.reject(new Error(NOT_ALLOWED))
    })
  }

/** Why a server at home isn't reached: the person hasn't let the app use the local network. */
export const NOT_ALLOWED = 'Lithium isn’t allowed to use this network.'

const answered = (key: string, input: RequestInfo | URL, init?: RequestInit) =>
  pageFetch(input, init).then(
    (response) => {
      markReachable(key, true)
      return response
    },
    (e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) markReachable(key, false)
      return Promise.reject(e)
    },
  )

const clients = new Map<string, ApiClient>()
let active: string | null = null

/** The server key-less calls use: the server being administered or set up, else the first one signed in to (else the first). */
export function activeKey(): string | null {
  const list = servers.get()
  if (active && list.some((s) => s.key === active)) return active
  // An entry kept without a sign-in (an old address, a server signed out of) would answer nothing.
  return (list.find(inUse) ?? list.find((s) => !s.disabled) ?? list[0])?.key ?? null
}

/** Makes `key` the server that key-less `api()` calls and personal settings use. */
export function setActive(key: string | null) {
  active = key
}

export function entry(key?: string | null): ServerEntry | undefined {
  const wanted = key ?? activeKey()
  return servers.get().find((s) => s.key === wanted)
}

/** The API client of server `key` (default: the active server). */
export function api(key?: string | null): ApiClient {
  const server = entry(key)
  const id = server?.key ?? ''
  let client = clients.get(id)
  if (!client) {
    client = createClient(server?.url ?? '', server?.token ?? null, server ? reportingFetch(server.key) : pageFetch)
    clients.set(id, client)
  }
  return client
}

/** An absolute URL for a path on server `key` (default: the active one), for media elements and links. */
export function absolute(path: string, key?: string | null): string {
  return /^https?:\/\//.test(path) ? path : `${entry(key)?.url ?? ''}${path}`
}

/** Adds or updates a server. */
export function putServer(next: ServerEntry) {
  clients.delete(next.key)
  servers.set((list) => (list.some((s) => s.key === next.key) ? list.map((s) => (s.key === next.key ? next : s)) : [...list, next]))
  save()
}

/** Updates part of a server's entry (its token after signing in, its user, its name). */
export function patchServer(key: string, change: Partial<ServerEntry>) {
  const current = servers.get().find((s) => s.key === key)
  if (current) putServer({ ...current, ...change })
}

/** Remembers the token from signing in to the active server (its own page's server uses the cookie). */
export function setToken(token: string | null) {
  const server = entry()
  // The page's own server signs in with its cookie; drop any token linked from another device.
  if (server) patchServer(server.key, { token: server.url === '' ? null : token })
}

/** Forgets a server and its sign-in on this device. */
export function removeServer(key: string) {
  clients.delete(key)
  servers.set((list) => list.filter((s) => s.key !== key))
  if (active === key) active = null
  save()
}

/** What a Lithium server tells about itself, or an error if none answers at `base`. */
export async function probeServer(base: string): Promise<{ key: string; name: string; needsSetup: boolean }> {
  if (isLocalAddress(base) && !(await ensureLocalNetwork())) throw new Error(NOT_ALLOWED)
  try {
    const [health, setup] = await Promise.all(
      ['/api/v1/health', '/api/v1/setup'].map((path) => fetch(`${base}${path}`, { signal: AbortSignal.timeout(5000), credentials: base ? 'omit' : 'include' })),
    )
    const body = (await health!.json()) as { public_key?: unknown; server_name?: unknown }
    const state = (await setup!.json()) as { needs_setup?: unknown }
    if (health!.ok && typeof body.public_key === 'string') {
      return { key: body.public_key, name: typeof body.server_name === 'string' ? body.server_name : '', needsSetup: state.needs_setup === true }
    }
  } catch {
    // Falls through to the message below.
  }
  throw new Error('No Lithium server answers at that address.')
}

/** Checks what a person typed and returns the server's base URL and identity. */
export async function checkServer(input: string): Promise<{ url: string; key: string; name: string; needsSetup: boolean }> {
  const url = normalizeAddress(input)
  if (!url) throw new Error('That doesn’t look like an address.')
  return { url, ...(await probeServer(url)) }
}

/** Servers in use (signed in, not turned off), for components. */
export function useServers(): ServerEntry[] {
  return servers.use().filter(inUse)
}

/** Every server on the device, signed in or not. */
export function useAllServers(): ServerEntry[] {
  return servers.use()
}

export const isAdminOf = (server: ServerEntry | undefined) => server?.user?.role === 'owner' || server?.user?.role === 'admin'

/** Where the Lithium Server app (or any server started on this computer) listens by default. */
export const THIS_COMPUTER = 'http://127.0.0.1:8730'

/** A server already running on this computer (the Lithium Server app's), for the desktop app's first screen; null when none answers. */
export async function findOnThisComputer(probe: (base: string) => ReturnType<typeof probeServer> = probeServer) {
  try {
    return { url: THIS_COMPUTER, ...(await probe(THIS_COMPUTER)) }
  } catch {
    return null
  }
}

// Allowed at last (here or in Android's settings): servers at home are asked again, and their pages load.
let wasAllowed = localNetwork.get() === 'granted'
localNetwork.subscribe(() => {
  const allowed = localNetwork.get() === 'granted'
  const refusedBefore = !wasAllowed
  wasAllowed = allowed
  if (!allowed || !refusedBefore) return
  for (const s of servers.get()) if (inUse(s) && isLocalAddress(s.url)) void api(s.key).GET('/api/v1/health').catch(() => null)
})
