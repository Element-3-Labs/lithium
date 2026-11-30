/** Set by a platform app (Android, Tizen, webOS, Xbox) before the page loads. */
export type Shell = { platform: 'android' | 'tizen' | 'webos' | 'xbox' | 'desktop'; tv: boolean }

declare global {
  interface Window {
    lithiumShell?: Shell
    __TAURI_INTERNALS__?: unknown
    Capacitor?: { getPlatform(): string; isNativePlatform(): boolean }
  }
}

/**
 * The platform app around the page, if any. Tauri and Capacitor mark themselves; other shells set `window.lithiumShell`.
 */
export function shell(): Shell | null {
  if (window.lithiumShell) return window.lithiumShell
  // The Android app (Capacitor) is a TV app first.
  if (window.Capacitor?.isNativePlatform() && window.Capacitor.getPlatform() === 'android') return { platform: 'android', tv: true }
  if (window.__TAURI_INTERNALS__) return { platform: 'desktop', tv: false }
  return null
}

/**
 * Served mode: this page comes from a Lithium server, which is the device's first server (its
 * session cookie). App mode: a platform app; every server is one the person added, with a token.
 */
export const mode: 'served' | 'app' = shell() ? 'app' : 'served'

// The servers themselves live in `servers.ts`; these are the calls most pages use.
export { absolute, api, checkServer, setToken } from './servers'

const DEVICE_NAMES: Record<Shell['platform'], string> = {
  android: 'Android TV',
  tizen: 'Samsung TV',
  webos: 'LG TV',
  xbox: 'Xbox',
  desktop: 'Desktop app',
}

/** How this device appears in the person's list of signed-in devices. */
export function deviceName(): string {
  const current = shell()
  return current ? DEVICE_NAMES[current.platform] : 'Web browser'
}
