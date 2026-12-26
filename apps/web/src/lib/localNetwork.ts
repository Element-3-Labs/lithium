import { registerPlugin } from '@capacitor/core'
import { createStore } from './store'

/** Android 17's local network permission: `blocked` when Android won't show its dialog again. */
export type LocalNetworkState = 'granted' | 'prompt' | 'denied' | 'blocked'

/** The permission, from the Android app (`LocalNetworkPlugin.java`), or a test's stand-in on `window.lithiumShell`. */
export type LocalNetworkPort = {
  state(): Promise<LocalNetworkState>
  /** Shows Android's dialog; answers the state after it. */
  request(): Promise<LocalNetworkState>
  openSettings(): Promise<void>
  /** The state changed outside the app (Android's settings), seen when the app comes back. */
  onChange(listener: (state: LocalNetworkState) => void): void
}

const LOCAL = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[fe80:|\[fd|[^.]+\.local$|[^.:[\]]+$)/i

/** Whether `url` is on the local network: a private or link-local address, `.local`, or a name without a dot. */
export function isLocalAddress(url: string): boolean {
  try {
    const { hostname, protocol } = new URL(url)
    return protocol.startsWith('http') && LOCAL.test(hostname)
  } catch {
    return false
  }
}

function pluginPort(): LocalNetworkPort {
  type Answer = { state: LocalNetworkState }
  type Plugin = {
    state(): Promise<Answer>
    request(): Promise<Answer>
    openSettings(): Promise<void>
    addListener(event: 'change', listener: (answer: Answer) => void): Promise<unknown>
  }
  const plugin = registerPlugin<Plugin>('LocalNetwork')
  return {
    state: async () => (await plugin.state()).state,
    request: async () => (await plugin.request()).state,
    openSettings: () => plugin.openSettings(),
    onChange: (listener) => void plugin.addListener('change', ({ state }) => listener(state)),
  }
}

/** The app's port; none outside the Android app (nothing to ask for there). */
function findPort(): LocalNetworkPort | null {
  // Read from `window`, not `shell()`: connection.ts loads servers.ts, which needs this module first.
  if (window.lithiumShell?.localNetwork) return window.lithiumShell.localNetwork
  return window.Capacitor?.isNativePlatform() && window.Capacitor.getPlatform() === 'android' ? pluginPort() : null
}

/** The permission's state; `null` until the app answered. Granted where there's nothing to ask. */
export const localNetwork = createStore<LocalNetworkState | null>('granted')
/** Whether the explanation is open, and what it answers. */
export const explanation = createStore<((go: boolean) => void) | null>(null)

let port: LocalNetworkPort | null = null
/** "Not now": nothing asks again on its own until the person chooses "Allow local network". */
let declined = false
let asking: Promise<boolean> | null = null

/** Connects the port (main.tsx, and tests with their own). */
export function connectLocalNetwork(next: LocalNetworkPort | null = findPort()) {
  port = next
  declined = false
  asking = null
  explanation.set(null)
  if (!port) return localNetwork.set('granted')
  localNetwork.set(null)
  port.onChange((state) => localNetwork.set(state))
  void port.state().then(
    (state) => localNetwork.set(state),
    () => localNetwork.set('granted'),
  )
}

async function decide(from: LocalNetworkPort): Promise<boolean> {
  const state = localNetwork.get() ?? (await from.state())
  localNetwork.set(state)
  if (state === 'granted') return true
  if (state !== 'prompt' || declined) return false
  const go = await new Promise<boolean>((answer) => explanation.set(() => answer))
  explanation.set(null)
  if (!go) {
    declined = true
    return false
  }
  const after = await from.request()
  localNetwork.set(after)
  return after === 'granted'
}

/**
 * Before the app first reaches the local network: explains, then asks Android, once. True when it may
 * use the local network (always, outside the Android app). Calls made meanwhile share the one question.
 */
export function ensureLocalNetwork(): Promise<boolean> {
  if (!port || localNetwork.get() === 'granted') return Promise.resolve(true)
  return (asking ??= decide(port).finally(() => (asking = null)))
}

/**
 * "Allow local network": asks Android again, or opens the app's settings once Android no longer asks.
 * `explain`: the explanation first, when Android hasn't been asked yet ("Find servers on this network").
 */
export async function askAgain(explain = false): Promise<boolean> {
  if (!port) return true
  declined = false
  if (explain && localNetwork.get() === 'prompt') return ensureLocalNetwork()
  const state = await port.state()
  localNetwork.set(state)
  if (state === 'granted') return true
  if (state === 'blocked') {
    await port.openSettings()
    return false
  }
  const after = await port.request()
  localNetwork.set(after)
  return after === 'granted'
}

/** Whether a server at `url` can't be reached because the permission is missing. */
export const blockedFor = (url: string, state: LocalNetworkState | null) => state !== null && state !== 'granted' && isLocalAddress(url)
