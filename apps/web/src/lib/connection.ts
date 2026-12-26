/** Set by a platform app (Android, Tizen, webOS, Xbox) before the page loads. `form` says a phone from a tablet. */
export type Shell = {
  platform: 'android' | 'ios' | 'tizen' | 'webos' | 'xbox' | 'desktop'
  tv: boolean
  form?: 'phone' | 'tablet' | 'tv'
  /** The car screen's connection, when the shell brings its own (see `lib/car.ts`). */
  car?: import('./car').CarPort
  /** The app's own audio, when the shell brings its own (see `lib/nativeAudio.ts`). */
  audio?: import('./nativeAudio').AudioPort
  /** Android 17's local network permission (see `lib/localNetwork.ts`); a test brings its own. */
  localNetwork?: import('./localNetwork').LocalNetworkPort
  /** Nearby devices (see `lib/nearby.ts`); a test brings its own. */
  nearby?: import('./nearby').NearbyPort
}

declare global {
  interface Window {
    lithiumShell?: Shell
    __TAURI_INTERNALS__?: unknown
    Capacitor?: { getPlatform(): string; isNativePlatform(): boolean }
  }
}

/** An iPad says it's a Mac (desktop-class browsing), but has touch. */
function appleForm(): 'phone' | 'tablet' {
  return /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'tablet' : 'phone'
}

/**
 * The platform app around the page, if any. Tauri and Capacitor mark themselves; other shells set `window.lithiumShell`.
 */
export function shell(): Shell | null {
  if (window.lithiumShell) return window.lithiumShell
  // The Android app says whether it runs on a TV (`window.lithiumShell`, MainActivity); an older one ran only on TVs.
  if (window.Capacitor?.isNativePlatform() && window.Capacitor.getPlatform() === 'android') return { platform: 'android', tv: true }
  if (window.Capacitor?.isNativePlatform() && window.Capacitor.getPlatform() === 'ios') return { platform: 'ios', tv: false, form: appleForm() }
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
  ios: 'iPhone',
  tizen: 'Samsung TV',
  webos: 'LG TV',
  xbox: 'Xbox',
  desktop: 'Desktop app',
}

/** How this device appears in the person's list of signed-in devices. */
export function deviceName(): string {
  const current = shell()
  if (current?.platform === 'android' && !current.tv) return current.form === 'tablet' ? 'Android tablet' : 'Android phone'
  if (current?.platform === 'ios') return current.form === 'tablet' ? 'iPad' : 'iPhone'
  return current ? DEVICE_NAMES[current.platform] : 'Web browser'
}

/** What kind of device this app is, for the person's other apps and agents. */
export function appKind(): 'tv' | 'desktop' | 'phone' | 'browser' {
  const current = shell()
  return !current ? 'browser' : current.tv ? 'tv' : current.platform === 'android' || current.platform === 'ios' ? 'phone' : 'desktop'
}
