// What the app records for issue reports, in memory: a timeline of actions, errors, console lines,
// failed API calls and the player's state. No dependencies, so any module can record into it;
// the report itself is built by diagnostics.ts.
import { createStore } from './store'

const MAX_TEXT = 2_000

/** A fixed-size list: the oldest entry goes when a new one comes. */
export function ring<T>(max: number) {
  const items: T[] = []
  return {
    push(item: T) {
      items.push(item)
      if (items.length > max) items.shift()
    },
    list: () => [...items],
    clear: () => void (items.length = 0),
  }
}

const now = () => new Date().toISOString()
export const cut = (s: string, max = MAX_TEXT) => (s.length > max ? `${s.slice(0, max)}…` : s)
/** A URL or path without its query string (it can carry tokens): `/stream/3?token=x` → `/stream/3`. */
export const withoutQuery = (url: string) => url.replace(/[?#].*$/s, '')

type Entry = { at: string; type: string } & Record<string, unknown>
export const timeline = ring<Entry>(100)
const uncaught = ring<Entry>(30)
const consoleLines = ring<Entry>(50)
const requests = ring<Entry>(30)
const media = ring<Entry>(20)

export const record = (type: string, details: Record<string, unknown> = {}) => timeline.push({ at: now(), type, ...details })

/** A page change (router.tsx). */
export const recordRoute = (pathname: string, hash = '') => record('page', { path: pathname + hash })

/** A player event; errors and stream errors also go to the media errors. */
export function recordPlayer(event: string, details: Record<string, unknown> = {}) {
  record('player', { event, ...details })
  if (event.includes('error')) media.push({ at: now(), type: event, ...details })
}

/** API calls that failed, broke off or took over 3 s (pageFetch). */
export function recordRequest(r: { method: string; url: string; status: number; ms: number; requestId?: string | null; error?: string }) {
  if (r.status > 0 && r.status < 400 && r.ms < 3000) return
  requests.push({ at: now(), type: 'request', method: r.method, path: withoutQuery(new URL(r.url, location.href).pathname), status: r.status, ms: Math.round(r.ms), requestId: r.requestId ?? null, ...(r.error && { error: cut(r.error, 500) }) })
}

const CONTROLS =
  'button, a[href], summary, select, input[type=checkbox], input[type=radio], input[type=submit], input[type=button], [role=button], [role=link], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=tab], [role=switch], [role=checkbox], [role=radio], [data-media]'

/** The control a click landed on, by role and accessible name: never what's typed in a field. */
export function describeControl(target: EventTarget | null): { role: string; name: string; href?: string } | null {
  const el = target instanceof Element ? target.closest(CONTROLS) : null
  if (!el) return null
  const tag = el.tagName.toLowerCase()
  const role = el.getAttribute('role') ?? (tag === 'a' ? 'link' : tag === 'input' ? (el as HTMLInputElement).type : tag)
  const labelledBy = el.getAttribute('aria-labelledby')
  const labels = el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? [...(el.labels ?? [])].map((l) => l.textContent).join(' ') : ''
  const name =
    el.getAttribute('aria-label') ??
    (labelledBy ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '') ??
    ''
  const text = (name || labels || el.getAttribute('title') || (tag === 'select' ? '' : el.textContent) || '').replace(/\s+/g, ' ').trim()
  const href = el instanceof HTMLAnchorElement && el.origin === location.origin ? withoutQuery(el.pathname + el.hash) : undefined
  return { role, name: cut(text, 80), ...(href && { href }) }
}

const describeValue = (v: unknown): string => {
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack}` : ''}`
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}

const KEYS = new Set(['Escape', 'GoBack', 'BrowserBack'])

let installed = false
/** Starts recording: errors, console errors and warnings, activated controls, remote and media keys. */
export function installDiagnostics() {
  if (installed) return
  installed = true
  addEventListener('error', (event) => {
    // Failed images and scripts come here too (not ErrorEvents): they aren't errors of the app.
    if (!(event instanceof ErrorEvent)) return
    uncaught.push({ at: now(), type: 'error', message: cut(event.message, 500), source: event.filename ? `${withoutQuery(event.filename)}:${event.lineno}:${event.colno}` : undefined, stack: event.error instanceof Error ? cut(event.error.stack ?? '') : undefined })
  })
  addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason
    if (reason instanceof DOMException && reason.name === 'AbortError') return
    uncaught.push({ at: now(), type: 'rejection', message: cut(reason instanceof Error ? `${reason.name}: ${reason.message}` : describeValue(reason), 500), stack: reason instanceof Error ? cut(reason.stack ?? '') : undefined })
  })
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      consoleLines.push({ at: now(), type: level, message: cut(args.map(describeValue).join(' '), 1000) })
      original(...args)
    }
  }
  addEventListener(
    'click',
    (event) => {
      const control = describeControl(event.target)
      if (control) record('click', control)
    },
    { capture: true },
  )
  addEventListener('keydown', (event) => {
    if (KEYS.has(event.key) || event.key.startsWith('Media')) record('key', { key: event.key })
  }, { capture: true })
}

/** What the playing MediaPlayer says about itself (it fills this while it is on the page). */
export type PlayerInfo = {
  item: { id: number; kind: string; title: string } | null
  engine: 'exoplayer' | 'video' | 'native-hls' | 'hls.js'
  session: { id: string; method: string; reasons: string[]; start: number; duration: number | null; audio: number | null; subtitle: number | null } | null
  quality: number | null
  error: string
  position: () => number
  paused: boolean
  element: () => HTMLMediaElement | null
}
export const playerDiagnostics = createStore<PlayerInfo | null>(null)


/** Everything recorded, as lists (oldest first). */
export const recorded = () => ({ timeline: timeline.list(), uncaught: uncaught.list(), console: consoleLines.list(), requests: requests.list(), media: media.list() })

/** Forgets everything recorded (tests). */
export function resetDiagnostics() {
  for (const r of [timeline, uncaught, consoleLines, requests, media]) r.clear()
  playerDiagnostics.set(null)
}
