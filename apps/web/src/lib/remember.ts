import type { createBrowserRouter } from 'react-router'
import { isDesktop } from './desktop'
import { nativePlayer } from './nativePlayer'
import { createStore } from './store'
import { isTv } from './tv'

/** What this device keeps across restarts (each on by default). */
export type Remember = {
  /** The play queue. */
  queue: boolean
  /** Where the song in it was. */
  position: boolean
  /** The page the app was on (apps only). */
  page: boolean
  /** Where each page was scrolled, for Back. */
  scroll: boolean
  /** The queue panel, open or closed. */
  panel: boolean
}

const KEY = 'lithium-remember'
const DEFAULTS: Remember = { queue: true, position: true, page: true, scroll: true, panel: true }

/** The saved choice, with defaults for what's missing or unreadable. */
export function parseRemember(saved: string | null): Remember {
  try {
    const value = JSON.parse(saved ?? '{}') as Record<string, unknown>
    if (!value || typeof value !== 'object') return DEFAULTS
    return Object.fromEntries(Object.entries(DEFAULTS).map(([key, on]) => [key, typeof value[key] === 'boolean' ? value[key] : on])) as Remember
  } catch {
    return DEFAULTS
  }
}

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
    // Private mode or storage off: kept until the page closes.
  }
}

export const remember = createStore<Remember>(parseRemember(read(KEY)))
export function setRemember(patch: Partial<Remember>) {
  remember.set({ ...remember.get(), ...patch })
  write(KEY, JSON.stringify(remember.get()))
}

/** An app (desktop, TV, Android, a web app added to the home screen) rather than a browser tab: reopening it is a fresh start. */
export const isApp = () => isDesktop || isTv() || !!nativePlayer || (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches)

const PAGE = 'lithium-last-page'
/**
 * Pages not worth coming back to. The desktop's tray and voice windows share the app's storage:
 * their pages are never the main window's last page (it would open on them, and be sent Home, again and again).
 */
const PASSING = /^\/(login|setup|join|connect|profiles|voice|tray)(\/|$)/
/** Whether the app may reopen on `path`. */
export const reopensOn = (path: string) => path !== '/' && !PASSING.test(path)

/** Apps reopen on the page they were on; every page is noted as it opens. */
export function installPageMemory(router: ReturnType<typeof createBrowserRouter>) {
  const saved = read(PAGE)
  const { pathname } = router.state.location
  if (saved && reopensOn(saved) && pathname === '/' && isApp() && remember.get().page) void router.navigate(saved, { replace: true })
  return router.subscribe(({ location }) => {
    if (!remember.get().page) return write(PAGE, null)
    if (!PASSING.test(location.pathname)) write(PAGE, location.pathname + location.search)
  })
}
