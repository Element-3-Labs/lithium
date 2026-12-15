import { ArrowLeftRight, Bot, Bug, CalendarDays, Clapperboard, Compass, EyeOff, Headphones, Home, Inbox, Lightbulb, ListMusic, type LucideIcon, LogOut, MonitorSmartphone, Music, Pause, Play, RefreshCw, Repeat, Search, Server, Settings, SlidersHorizontal, Sparkles, Star, UsersRound } from 'lucide-react'
import type { Schemas } from '@lithium/api-client'
import { libraryIcon } from '@/lib/libraryIcons'
import { useEffect, useRef } from 'react'
import { SECTIONS } from '@/components/ServerLayout'
import { type LibraryView, viewParams, DEFAULT_VIEW } from './librarySort'
import { canRequest } from './requests'
import { serverPath } from './serverPaths'
import { isAdminOf, type ServerEntry } from './servers'
import { createStore } from './store'

/** Which palette is open: Find (Cmd/Ctrl+P, or the sidebar's entry), Actions (Cmd/Ctrl+Shift+P), or none. */
export type PaletteMode = 'find' | 'actions'
export const paletteOpen = createStore<false | PaletteMode>(false)

/** What had focus when the palette opened: it gets it back on close. */
let returnFocus: Element | null = null

/** Opens a palette (remembering where focus was), or closes it. */
export function setPaletteOpen(open: boolean, mode: PaletteMode = 'find') {
  if (open && !paletteOpen.get()) returnFocus = document.activeElement
  paletteOpen.set(open && mode)
}

/** What had focus before the palette: a dialog opened from it gives focus back there. */
export const paletteOpener = () => returnFocus

/** Gives focus back to what had it before the palette, when it's still on the page. */
export function restorePaletteFocus() {
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus()
  returnFocus = null
}

/** A group's heading: Recent, Titles, Go to, Actions…, or what's open ("Muse", "Now playing · Heat"). */
export type PaletteGroup = string
export type PaletteAction = 'toggle-music' | 'advanced-on' | 'advanced-off' | 'sign-out' | 'scan-all' | 'switch-server' | 'feedback-feature' | 'feedback-issue' | 'remote' | 'assistant' | 'together-join'

/** A row: a page to open (`to`), a named action, or code to run (commands of what's open). */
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
  run?: () => unknown
  /** Its keyboard shortcut, when it has one (e.g. "K", "Space"). */
  shortcut?: string
}

/** Commands of what's open (a title page, the music, the player), by who registered them. */
export const paletteCommands = createStore<Record<string, { title: string; items: PaletteItem[] }>>({})

/** Offers `items` in the palette under `title` while the calling component is mounted. */
export function usePaletteCommands(key: string, title: string, items: PaletteItem[]) {
  // Each command runs the latest version of its action; the store changes only with what's offered.
  const latest = useRef(items)
  latest.current = items
  const signature = `${title}|${items.map((i) => `${i.id}:${i.label}:${i.hint ?? ''}`).join('|')}`
  useEffect(() => {
    const offered = latest.current.map((i) => ({ ...i, group: title, run: i.run && (() => latest.current.find((x) => x.id === i.id)?.run?.()) }))
    paletteCommands.set((all) => ({ ...all, [key]: { title, items: offered } }))
  }, [key, signature])
  useEffect(
    () => () =>
      paletteCommands.set((all) => {
        const { [key]: _gone, ...rest } = all
        return rest
      }),
    [key],
  )
}

/** Verbs that turn titles into commands ("play muse"), longest first. */
export const VERBS = ['start radio', 'play next', 'play', 'shuffle', 'queue', 'resume', 'watch', 'download', 'request', 'open'] as const
export type Verb = (typeof VERBS)[number]

/** `{ verb, rest }` when the text starts with a verb and a title, else null. */
export function parseVerb(text: string): { verb: Verb; rest: string } | null {
  const lower = text.trimStart().toLowerCase()
  for (const verb of VERBS) {
    if (lower.startsWith(`${verb} `)) {
      const rest = text.trimStart().slice(verb.length).trim()
      if (rest) return { verb, rest }
    }
  }
  return null
}

/** What the palette offers depends on: who is signed in where, and what's going on. */
export type PaletteContext = {
  servers: ServerEntry[]
  libraries: { server: string; id: number; name: string; kind: Schemas['LibraryKind'] }[]
  playlists: Record<string, { id: number; name: string }[]>
  advanced: boolean
  /** Profiles this device can switch to. */
  canSwitch: boolean
  /** Music queued, and whether it's paused. */
  music: { paused: boolean } | null
  /** The assistant answers this person (on, with a model). */
  assistant?: boolean
}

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
    ...c.libraries.map((l) => go(`/libraries/${l.server}/${l.id}`, l.name, libraryIcon(l), several ? `Library · ${name(l.server)}` : 'Library')),
    ...Object.entries(c.playlists).flatMap(([server, list]) =>
      list.map((p) => go(`/playlists/${encodeURIComponent(server)}/${p.id}`, p.name, ListMusic, several ? `Playlist · ${name(server)}` : 'Playlist')),
    ),
    go('/settings', 'Settings', Settings),
    go('/settings/music-apps', 'Music apps', Headphones),
    go('/settings/watch-history', 'Watch history', Clapperboard),
    go('/settings/agents', 'Agents & API', Bot),
    ...(c.canSwitch ? [go('/profiles', 'Switch profile', Repeat)] : []),
    ...libraryViews(c),
    ...c.servers.filter(isAdminOf).flatMap((s) => SECTIONS.map((section) => go(serverPath(s.key, section.path), section.label, Server, `Admin · ${s.name}`))),
  ]
}

/** Each library's handy views: unwatched (not music), recently added, by rating. */
export function libraryViews(c: Pick<PaletteContext, 'libraries' | 'servers'>): PaletteItem[] {
  const several = c.servers.length > 1
  const name = (key: string) => c.servers.find((s) => s.key === key)?.name ?? ''
  return c.libraries.flatMap((l) => {
    const base = `/libraries/${l.server}/${l.id}`
    const hint = several ? `View · ${name(l.server)}` : 'View'
    const view = (id: string, label: string, icon: LucideIcon, change: Partial<LibraryView>): PaletteItem => ({
      id: `view:${l.server}:${l.id}:${id}`,
      group: 'Go to',
      label,
      icon,
      hint,
      to: `${base}?${new URLSearchParams(viewParams({ ...DEFAULT_VIEW, ...change }))}`,
    })
    return [
      ...(l.kind === 'music' ? [] : [view('unwatched', `Unwatched ${l.name}`, EyeOff, { unwatched: true })]),
      view('added', `Recently added ${l.name}`, Sparkles, { sort: 'added', order: 'desc' }),
      view('rating', `${l.name} by rating`, Star, { sort: 'rating', order: 'desc' }),
    ]
  })
}

/** Things to do from anywhere. */
export function actions(c: PaletteContext): PaletteItem[] {
  const act = (action: PaletteAction, label: string, icon: LucideIcon): PaletteItem => ({ id: `do:${action}`, group: 'Actions', label, icon, action })
  return [
    ...(c.music ? [act('toggle-music', c.music.paused ? 'Play music' : 'Pause music', c.music.paused ? Play : Pause)] : []),
    c.advanced ? act('advanced-off', 'Turn advanced settings off', SlidersHorizontal) : act('advanced-on', 'Turn advanced settings on', SlidersHorizontal),
    ...(c.servers.some(isAdminOf) ? [act('scan-all', 'Scan all libraries', RefreshCw)] : []),
    // Several servers: make another one the active one (its settings, its Home).
    ...(c.servers.length > 1 ? c.servers.map((s): PaletteItem => ({ id: `switch:${s.key}`, group: 'Actions', label: `Switch to ${s.name || 'this server'}`, icon: ArrowLeftRight, action: 'switch-server', server: s.key })) : []),
    ...(c.assistant ? [act('assistant', 'Ask the assistant', Sparkles)] : []),
    act('remote', 'Control another app', MonitorSmartphone),
    act('together-join', 'Join a group watching together', UsersRound),
    act('feedback-feature', 'Request a feature', Lightbulb),
    act('feedback-issue', 'Declare an issue', Bug),
    act('sign-out', 'Sign out', LogOut),
  ]
}

/** Actions that need someone at this screen: other apps and agents don't get them. */
const LOCAL_ONLY: PaletteAction[] = ['sign-out', 'feedback-feature', 'feedback-issue', 'remote', 'assistant', 'together-join']

/** The palette's fixed rows other apps and agents may run here: its places, views and actions. */
export function reportedRows(c: PaletteContext): PaletteItem[] {
  return [...places(c), ...actions(c)].filter((row) => !row.action || !LOCAL_ONLY.includes(row.action))
}

/** `reportedRows`, runnable, as this app offers them now (kept by `CommandPalette`). */
export const paletteRows = createStore<{ id: string; label: string; run: () => unknown }[]>([])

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
export type RecentTitle = { ref: string; title: string; hint?: string; poster?: string | null; server: string; /** The item on `server` (its actions); absent in older entries. */ id?: number; kind?: string }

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

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * The row spoken words clearly mean: with a verb ("play muse"), its only command or the one named
 * exactly; else the title, person or place named exactly. Null: let the person choose.
 */
export function clearMatch<T extends { id: string; label: string }>(items: T[], searched: string, verb: string | null): T | null {
  const wanted = plain(searched)
  if (verb && verb !== 'request' && verb !== 'open') {
    const commands = items.filter((i) => i.id.startsWith('verb:'))
    if (commands.length === 1) return commands[0]!
    return commands.find((c) => plain(c.label).endsWith(` ${wanted}`)) ?? null
  }
  return items.find((i) => i.id !== 'search' && !i.id.startsWith('request:') && plain(i.label) === wanted) ?? null
}
