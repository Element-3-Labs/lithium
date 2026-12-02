import { CalendarDays, Clapperboard, Compass, Film, Home, Inbox, ListMusic, type LucideIcon, LogOut, Music, Pause, Play, RefreshCw, Repeat, Search, Server, Settings, SlidersHorizontal, Tv } from 'lucide-react'
import { SECTIONS } from '@/components/ServerLayout'
import { canRequest } from './requests'
import { serverPath } from './serverPaths'
import { isAdminOf, type ServerEntry } from './servers'
import { createStore } from './store'

/** Whether the command palette is open (Cmd/Ctrl+P, or the sidebar's entry). */
export const paletteOpen = createStore(false)

/** What had focus when the palette opened: it gets it back on close. */
let returnFocus: Element | null = null

/** Opens the palette (remembering where focus was), or closes it. */
export function setPaletteOpen(open: boolean) {
  if (open && !paletteOpen.get()) returnFocus = document.activeElement
  paletteOpen.set(open)
}

/** Gives focus back to what had it before the palette, when it's still on the page. */
export function restorePaletteFocus() {
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus()
  returnFocus = null
}

export type PaletteGroup = 'Recent' | 'Titles' | 'Go to' | 'Actions' | 'Search'
export type PaletteAction = 'toggle-music' | 'advanced-on' | 'advanced-off' | 'sign-out' | 'scan-all'

/** A row: a page to open (`to`) or an action to run. */
export type PaletteItem = {
  id: string
  group: PaletteGroup
  label: string
  /** Muted words on the right: kind and year, server, section. */
  hint?: string
  icon?: LucideIcon
  poster?: string | null
  server?: string
  to?: string
  action?: PaletteAction
}

/** What the palette offers depends on: who is signed in where, and what's going on. */
export type PaletteContext = {
  servers: ServerEntry[]
  libraries: { server: string; id: number; name: string; kind: 'movies' | 'shows' | 'music' | 'other' }[]
  playlists: Record<string, { id: number; name: string }[]>
  advanced: boolean
  /** Profiles this device can switch to. */
  canSwitch: boolean
  /** Music queued, and whether it's paused. */
  music: { paused: boolean } | null
}

const kindIcon = { movies: Film, shows: Tv, music: Music, other: Clapperboard } as const

/** Pages to go to: the sidebar's, the libraries and playlists, and administered servers' pages. */
export function places(c: PaletteContext): PaletteItem[] {
  const several = c.servers.length > 1
  const name = (key: string) => c.servers.find((s) => s.key === key)?.name ?? ''
  const go = (to: string, label: string, icon: LucideIcon, hint?: string): PaletteItem => ({ id: `go:${to}`, group: 'Go to', label, icon, hint, to })
  return [
    go('/', 'Home', Home),
    go('/search', 'Search', Search),
    go('/discover', 'Discover', Compass),
    go('/calendar', 'Calendar', CalendarDays),
    ...(c.servers.some(canRequest) ? [go('/requests', 'Requests', Inbox)] : []),
    ...c.libraries.map((l) => go(`/libraries/${l.server}/${l.id}`, l.name, kindIcon[l.kind], several ? `Library · ${name(l.server)}` : 'Library')),
    ...Object.entries(c.playlists).flatMap(([server, list]) =>
      list.map((p) => go(`/playlists/${encodeURIComponent(server)}/${p.id}`, p.name, ListMusic, several ? `Playlist · ${name(server)}` : 'Playlist')),
    ),
    go('/settings', 'Settings', Settings),
    ...(c.canSwitch ? [go('/profiles', 'Switch profile', Repeat)] : []),
    ...c.servers.filter(isAdminOf).flatMap((s) => SECTIONS.map((section) => go(serverPath(s.key, section.path), section.label, Server, `Admin · ${s.name}`))),
  ]
}

/** Things to do from anywhere. */
export function actions(c: PaletteContext): PaletteItem[] {
  const act = (action: PaletteAction, label: string, icon: LucideIcon): PaletteItem => ({ id: `do:${action}`, group: 'Actions', label, icon, action })
  return [
    ...(c.music ? [act('toggle-music', c.music.paused ? 'Play music' : 'Pause music', c.music.paused ? Play : Pause)] : []),
    c.advanced ? act('advanced-off', 'Turn advanced settings off', SlidersHorizontal) : act('advanced-on', 'Turn advanced settings on', SlidersHorizontal),
    ...(c.servers.some(isAdminOf) ? [act('scan-all', 'Scan all libraries', RefreshCw)] : []),
    act('sign-out', 'Sign out', LogOut),
  ]
}

/** Folds case and accents away. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * How well `query` matches `text`: its letters in order (spaces match anywhere), more for word
 * starts and letters in a row, less for gaps; `null` when it doesn't match, or only by letters
 * scattered through the text ("test" isn't "Turn advanced settings on").
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = fold(query).replace(/\s+/g, '')
  const t = fold(text)
  if (!q) return 0
  let score = 0
  let from = 0
  let previous = -2
  for (const letter of q) {
    const at = t.indexOf(letter, from)
    if (at < 0) return null
    const wordStart = at === 0 || /[\s\-_/·(.,:]/.test(t[at - 1]!)
    score += wordStart ? 10 : at === previous + 1 ? 6 : 1
    score -= Math.min(at - from, 5) * 0.5
    previous = at
    from = at + 1
  }
  return score >= MIN_SCORE_PER_LETTER * q.length ? score : null
}

/** A word start scores 10, a letter in a row 6, a stray letter 1: on average, mostly the first two. */
const MIN_SCORE_PER_LETTER = 5

/** The items matching `query`, best first, at most `max`. */
export function filterItems(query: string, items: PaletteItem[], max = 5): PaletteItem[] {
  return items
    .map((item) => ({ item, score: fuzzyScore(query, item.label) }))
    .filter((r): r is { item: PaletteItem; score: number } => r.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((r) => r.item)
}

/** A title opened recently on this device. */
export type RecentTitle = { ref: string; title: string; hint?: string; poster?: string | null; server: string }

const RECENT_KEY = 'lithium-recent-titles'
const RECENT_MAX = 5

/** `list` with `title` first, once, and at most 5. */
export const withRecent = (list: RecentTitle[], title: RecentTitle) => [title, ...list.filter((t) => t.ref !== title.ref)].slice(0, RECENT_MAX)

/** The recent titles; empty when storage is off or holds something else. */
export function recentTitles(): RecentTitle[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((t): t is RecentTitle => typeof t?.ref === 'string' && typeof t?.title === 'string' && typeof t?.server === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

/** Remembers a title the person opened, for the palette's Recent. */
export function rememberTitle(title: RecentTitle) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withRecent(recentTitles(), title)))
  } catch {
    // Storage off: Recent stays as it is.
  }
}
