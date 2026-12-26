import { registerPlugin } from '@capacitor/core'
import { deviceName, shell } from './connection'
import type { LinkedServer } from './link'
import { localNetwork } from './localNetwork'

/** Another Lithium app, or a server, found on the home network. */
export type Found = { name: string; url: string; key?: string | null }
/** `address`: this computer's network address (desktop), for servers it reaches as `localhost`. */
export type NearbyState = { device: string; address?: string | null; apps: Found[]; servers: Found[] }
/** Another device asking for this device's servers. */
export type NearbyRequest = { id: number; device: string; code: string }

/** Nearby devices, from the app (desktop: nearby.rs; Android: NearbyPlugin.java), or a test's stand-in on `window.lithiumShell`. */
export type NearbyPort = {
  /** Starts announcing and looking, once the app may use the local network (Android 17 asks first). */
  start(): Promise<void>
  state(): Promise<NearbyState>
  setOffer(servers: string[]): Promise<void>
  /** `false` when the request is no longer waiting (expired): nothing was sent. */
  answer(id: number, bundle: { servers: LinkedServer[] } | null): Promise<boolean>
  onRequest(listener: (request: NearbyRequest) => void): Promise<() => void>
  /** A request that expired unanswered: its prompt closes. */
  onExpired(listener: (id: number) => void): Promise<() => void>
}

/** The desktop app (Rust, `nearby.rs`). */
function desktop(): NearbyPort {
  const invoke = async <T,>(command: string, args?: Record<string, unknown>) => (await import('@tauri-apps/api/core')).invoke<T>(command, args)
  return {
    start: async () => {},
    state: () => invoke<NearbyState>('nearby_state'),
    setOffer: (servers) => invoke('nearby_set_offer', { servers }),
    answer: (id, bundle) => invoke<boolean>('nearby_answer', { id, bundle }),
    onRequest: async (listener) => (await import('@tauri-apps/api/event')).listen<NearbyRequest>('nearby-request', (event) => listener(event.payload)),
    onExpired: async (listener) => (await import('@tauri-apps/api/event')).listen<number>('nearby-expired', (event) => listener(event.payload)),
  }
}

/** The Android app (`NearbyPlugin.java`). */
function android(): NearbyPort {
  type Plugin = {
    start(): Promise<void>
    state(): Promise<NearbyState>
    setOffer(options: { servers: string[] }): Promise<void>
    answer(options: { id: number; bundle?: { servers: LinkedServer[] } }): Promise<{ ok: boolean }>
    addListener(event: 'request', listener: (request: NearbyRequest) => void): Promise<{ remove(): Promise<void> }>
    addListener(event: 'expired', listener: (expired: { id: number }) => void): Promise<{ remove(): Promise<void> }>
  }
  const plugin = registerPlugin<Plugin>('Nearby')
  return {
    start: () => plugin.start(),
    state: () => plugin.state(),
    setOffer: (servers) => plugin.setOffer({ servers }),
    answer: async (id, bundle) => (await plugin.answer(bundle ? { id, bundle } : { id })).ok,
    onRequest: async (listener) => {
      const handle = await plugin.addListener('request', listener)
      return () => void handle.remove()
    },
    onExpired: async (listener) => {
      const handle = await plugin.addListener('expired', ({ id }) => listener(id))
      return () => void handle.remove()
    },
  }
}

const here = shell()
/** Nearby devices, in the desktop and Android apps only (browsers can't use the local network this way). */
export const nearby: NearbyPort | null = here?.nearby ?? (here?.platform === 'desktop' ? desktop() : here?.platform === 'android' ? android() : null)

// Android 17: announcing and looking start once the app may use the local network, however it was allowed.
if (nearby) localNetwork.subscribe(() => localNetwork.get() === 'granted' && void nearby!.start().catch(() => {}))

/** The server names another app offers (names only). */
export async function offerOf(app: Found): Promise<string[]> {
  try {
    const response = await fetch(`${app.url}/offer`, { signal: AbortSignal.timeout(3000) })
    const offer = (await response.json()) as { servers?: unknown }
    return Array.isArray(offer.servers) ? offer.servers.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

/** `http://localhost:8730` → `http://192.168.1.20:8730` on the desktop app, so other devices can reach it. */
export async function reachable(url: string): Promise<string> {
  if (!/^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/.test(url)) return url
  const address = (await nearby?.state().catch(() => null))?.address
  return address ? url.replace(/^(https?:\/\/)[^/:]+/, `$1${address}`) : url
}

/** Four digits shown on both screens, so the person can tell the request is this device's. */
export const newCode = () => String(Math.floor(Math.random() * 10_000)).padStart(4, '0')

/**
 * Asks another app for its servers. Resolves with them once the person accepts there; throws
 * when they decline, or after two minutes.
 */
export async function askFor(app: Found, code: string): Promise<LinkedServer[]> {
  let response: Response
  try {
    response = await fetch(`${app.url}/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // The desktop app knows the computer's name; others use their kind of device.
      body: JSON.stringify({ device: (await nearby?.state().catch(() => null))?.device || deviceName(), code }),
      signal: AbortSignal.timeout(130_000),
    })
  } catch {
    throw new Error(`${app.name} didn’t answer.`)
  }
  if (response.status === 403) throw new Error(`${app.name} declined.`)
  if (!response.ok) throw new Error(`Something went wrong (${response.status}).`)
  const { servers } = (await response.json()) as { servers?: LinkedServer[] }
  if (!Array.isArray(servers) || servers.length === 0) throw new Error(`${app.name} has no servers to share.`)
  return servers
}
