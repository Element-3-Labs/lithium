import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { openNowPlaying } from './nowPlaying'
import { isPhone } from './phone'
import { api, entry } from './servers'
import { remember } from './remember'
import { createStore } from './store'

type Item = Schemas['Item']

/** One thing in the queue, on the server that has the copy; `key` tells two of the same apart. */
export type Entry = {
  key: string
  server: string
  item: Item
  album?: string | null
  albumId?: number | null
  artist?: string | null
  artistId?: number | null
  /** The album's cover, for tracks without their own. */
  poster?: string | null
  /** A Discover preview (30 s, from the store): no server; `ref` is its Discover album. */
  preview?: { url: string; ref: string }
}
export type Repeat = 'off' | 'all' | 'one'
/** What plays: the queue, where in it, and how it goes on. */
export type Queue = {
  items: Entry[]
  index: number
  paused: boolean
  repeat: Repeat
  /** The order before a shuffle, for Unshuffle. */
  original?: Entry[]
  /** The player is put away (a closed video, or restored at start): the queue stays. */
  closed?: boolean
  /** Bumped to start the current entry over (Repeat one). */
  round?: number
}

/** Music kinds: no "watched" for them. */
export const isMusic = (kind: string) => kind === 'artist' || kind === 'album' || kind === 'track'
/** What the queue can hold, and the containers it can fill from. */
export const isQueueable = (kind: string) => isMusic(kind) || kind === 'video'

let keys = 0
/** Queue entries for items of `server`; `about` adds album and artist where the items lack them. */
export function toEntries(server: string, items: (Item & Partial<Schemas['Playable']>)[], about: Partial<Entry> = {}): Entry[] {
  return items.map((item) => ({
    key: `${Date.now().toString(36)}-${keys++}`,
    server,
    item,
    album: item.album ?? about.album,
    albumId: item.album_id ?? about.albumId,
    artist: item.artist ?? about.artist,
    artistId: item.artist_id ?? about.artistId,
    poster: about.poster,
  }))
}

/** A Discover track's preview as a queue entry; its stand-in item has an id of its own, from the URL. */
export function previewEntry(track: { title: string; length: number | null; preview: string }, about: { album: string; artist?: string | null; poster?: string | null; ref: string }): Entry {
  let id = 0
  for (const char of track.preview) id = (id * 31 + char.charCodeAt(0)) | 0
  // shortcut: a stand-in item (only what the queue reads); a real preview type would replace it.
  const item = { id: -Math.abs(id) - 1, title: track.title, kind: 'track', length: track.length ?? 30, poster_url: null } as Item
  return { key: `${Date.now().toString(36)}-${keys++}`, server: '', item, album: about.album, artist: about.artist, poster: about.poster, preview: { url: track.preview, ref: about.ref } }
}

/** The tracks or videos of an item or a library, in album order or shuffled. */
export async function playableOf(server: string, of: { item: number } | { library: number }, shuffle = false): Promise<Entry[]> {
  const query = { query: { shuffle } }
  const found =
    'item' in of
      ? await unwrap(api(server).GET('/api/v1/items/{id}/playable', { params: { path: { id: of.item }, ...query } }))
      : await unwrap(api(server).GET('/api/v1/libraries/{id}/playable', { params: { path: { id: of.library }, ...query } }))
  return toEntries(server, found)
}

// Pure steps over the queue (tested); the store below applies them.

const fresh = (items: Entry[], index = 0, previous?: Queue | null): Queue | null =>
  items.length ? { items, index: Math.min(Math.max(index, 0), items.length - 1), paused: false, repeat: previous?.repeat ?? 'off' } : null

/** Fisher–Yates; `random` for tests. */
export function shuffled<T>(list: T[], random = Math.random): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** Right after the current entry (or at the start of an empty queue). */
export function insertNext(state: Queue | null, entries: Entry[]): Queue | null {
  if (!state) return fresh(entries)
  const at = state.index + 1
  return { ...state, items: [...state.items.slice(0, at), ...entries, ...state.items.slice(at)] }
}

export function append(state: Queue | null, entries: Entry[]): Queue | null {
  return state ? { ...state, items: [...state.items, ...entries] } : fresh(entries)
}

/** Without `keys`; removing the current entry plays the one after it. */
export function without(state: Queue, keys: string[]): Queue | null {
  const drop = new Set(keys)
  const items = state.items.filter((e) => !drop.has(e.key))
  if (!items.length) return null
  const current = state.items[state.index]!
  if (!drop.has(current.key)) return { ...state, items, index: items.indexOf(current) }
  const after = state.items.slice(state.index + 1).find((e) => !drop.has(e.key))
  return { ...state, items, index: after ? items.indexOf(after) : items.length - 1, paused: !after || state.paused }
}

/** Plays the entry at `index` and drops everything before it (the unshuffle order keeps the rest). */
export function fromHere(state: Queue, index: number): Queue {
  const items = state.items.slice(index)
  const kept = new Set(items.map((e) => e.key))
  return { ...state, items, index: 0, paused: false, closed: false, original: state.original?.filter((e) => kept.has(e.key)) }
}

/** Moves the entry `key` to `to` (clamped); the current entry stays current. */
export function moved(state: Queue, key: string, to: number): Queue {
  const from = state.items.findIndex((e) => e.key === key)
  if (from < 0) return state
  const items = [...state.items]
  const [entry] = items.splice(from, 1)
  items.splice(Math.min(Math.max(to, 0), items.length), 0, entry!)
  return { ...state, items, index: items.indexOf(state.items[state.index]!) }
}

/**
 * Shuffles the whole queue: the current entry goes first (it plays on), every other one, those
 * already played included, follows in a random order. The order before is kept for Unshuffle.
 */
export function shuffleAll(state: Queue, random = Math.random): Queue {
  const current = state.items[state.index]
  if (!current) return state
  const rest = state.items.filter((_, i) => i !== state.index)
  return { ...state, items: [current, ...shuffled(rest, random)], index: 0, original: state.original ?? state.items }
}

/** Back to the order before the shuffle; entries added since stay, at the end. */
export function unshuffle(state: Queue): Queue {
  if (!state.original) return state
  const present = new Set(state.items.map((e) => e.key))
  const before = state.original.filter((e) => present.has(e.key))
  const kept = new Set(before.map((e) => e.key))
  const items = [...before, ...state.items.filter((e) => !kept.has(e.key))]
  return { ...state, items, index: items.indexOf(state.items[state.index]!), original: undefined }
}

/** Where Next goes: the following entry, wrapping with Repeat all; null at the end. */
export function nextIndex(state: Queue): number | null {
  if (state.index + 1 < state.items.length) return state.index + 1
  return state.repeat === 'all' ? 0 : null
}
export function previousIndex(state: Queue): number | null {
  if (state.index > 0) return state.index - 1
  return state.repeat === 'all' ? state.items.length - 1 : null
}

/** After the current entry played to its end: again (Repeat one), the next, or stop there, paused. */
export function afterEnd(state: Queue): Queue {
  if (state.repeat === 'one') return { ...state, round: (state.round ?? 0) + 1, paused: false }
  const next = nextIndex(state)
  return next == null ? { ...state, paused: true } : { ...state, index: next, paused: false }
}

/** Under the title: artist and album. */
export const entryLine = (entry: Entry) => [entry.artist, entry.album].filter(Boolean).join(' · ') || undefined
/** The entry's picture: its own, else its album's. */
export const entryPoster = (entry: Entry) => entry.item.poster_url ?? entry.poster ?? (entry.albumId ? `/api/v1/items/${entry.albumId}/images/poster?v=0` : null)

// The store.

/** Whether the queue panel is open (the bar's queue button, Q). */
export const queuePanel = createStore(false)

export const queue = createStore<Queue | null>(null)
/** The player's play/pause, set while it's mounted, so rows can pause what plays. */
export const playerToggle: { current: (() => void) | null } = { current: null }

export const current = (state: Queue | null) => state?.items[state.index]
/** Whether `entry` (by server and item) is the one the player has. */
export function isCurrent(state: Queue | null, entry: Pick<Entry, 'server' | 'item'>): boolean {
  const now = current(state)
  return !!now && now.server === entry.server && now.item.id === entry.item.id
}

/** Plays `entries` from `index`, replacing the queue; the current item toggles pause instead. */
export function playNow(entries: Entry[], index = 0) {
  const entry = entries[index]
  if (!entry) return
  const state = queue.get()
  if (isCurrent(state, entry) && !state?.closed && playerToggle.current) return playerToggle.current()
  queue.set((previous) => fresh(entries, index, previous))
  // On a phone, a song the person picks opens the full-screen player (QueuePlayer closes it when it plays elsewhere).
  if (entry.item.kind === 'track' && isPhone()) openNowPlaying()
}
export const shufflePlay = (entries: Entry[]) => playNow(shuffled(entries))
export const playNext = (entries: Entry[]) => queue.set((state) => insertNext(state, entries))
export const addToQueue = (entries: Entry[]) => queue.set((state) => append(state, entries))
export const remove = (keys: string[]) => queue.set((state) => state && without(state, keys))
export const move = (key: string, to: number) => queue.set((state) => state && moved(state, key, to))
export const clearUpcoming = () => queue.set((state) => state && { ...state, items: state.items.slice(0, state.index + 1), original: undefined })
export const shuffleQueue = () => queue.set((state) => state && shuffleAll(state))
export const unshuffleQueue = () => queue.set((state) => state && unshuffle(state))
export const setRepeat = (repeat: Repeat) => queue.set((state) => state && { ...state, repeat })
export const playFrom = (index: number) => queue.set((state) => (state && index >= 0 && index < state.items.length ? fromHere(state, index) : state))
export const jump = (index: number) => queue.set((state) => state && index >= 0 && index < state.items.length ? { ...state, index, paused: false, closed: false } : state)
/** Next or previous; false at either end (Repeat all wraps). */
export function step(delta: 1 | -1): boolean {
  const state = queue.get()
  const to = state && (delta > 0 ? nextIndex(state) : previousIndex(state))
  if (state == null || to == null) return false
  jump(to)
  return true
}
export const ended = () => queue.set((state) => state && afterEnd(state))
export const setPaused = (paused: boolean) => queue.set((state) => (state && state.paused !== paused ? { ...state, paused } : state))
/** Puts the player away, keeping the queue (a closed video). */
export const closePlayer = () => queue.set((state) => state && { ...state, paused: true, closed: true })
export const resume = () => queue.set((state) => state && { ...state, paused: false, closed: false })
export const stop = () => queue.set(null)

// Kept on this device: the queue comes back, put away, after a restart.

const STORAGE = 'lithium-queue'

const PANEL = 'lithium-queue-panel'

/** Where the current song was: `{ key, seconds }` of its entry. */
type Position = { key: string; seconds: number }

/**
 * The saved queue and where its song was, or nulls when there is none, it's unreadable, or its song
 * is on a server this device no longer knows (forgotten, or its key renewed): it couldn't play.
 */
export function restore(saved: string | null, known: (server: string) => boolean = () => true): { queue: Queue | null; position: Position | null } {
  try {
    const value = JSON.parse(saved ?? 'null') as (Queue & { position?: Position }) | null
    if (!value || !Array.isArray(value.items) || !value.items.length || typeof value.index !== 'number') return { queue: null, position: null }
    if (!known(value.items[value.index]?.server ?? '')) return { queue: null, position: null }
    const restored = { ...fresh(value.items, value.index)!, repeat: value.repeat ?? 'off', original: value.original, paused: true, closed: true }
    const at = value.position
    const position = at && typeof at.seconds === 'number' && at.seconds >= 0 && current(restored)?.key === at.key ? { key: at.key, seconds: at.seconds } : null
    return { queue: restored, position }
  } catch {
    return { queue: null, position: null }
  }
}

/** Where the restored song starts, taken once by its player. */
let restoredAt: Position | null = null
/** Where the song playing is, saved with the queue now and then. */
let position: Position | null = null
let savedAt = 0

/** Plays `entries` from `index`, its song starting at `seconds` (a queue moved here from another app). */
export function playNowFrom(entries: Entry[], index: number, seconds: number) {
  const entry = entries[index]
  if (!entry) return
  restoredAt = seconds > 0 ? { key: entry.key, seconds } : null
  queue.set((previous) => fresh(entries, index, previous))
}

/** Where the restored queue's song was (once, for entry `key`); nothing after that. */
export function takeRestoredAt(key: string): number | undefined {
  if (restoredAt?.key !== key) return undefined
  const seconds = restoredAt.seconds
  restoredAt = null
  return seconds
}

function save() {
  const state = queue.get()
  const { queue: keep, position: at } = remember.get()
  try {
    if (state && keep)
      localStorage.setItem(
        STORAGE,
        JSON.stringify({ items: state.items, index: state.index, repeat: state.repeat, original: state.original, position: at && position?.key === current(state)?.key ? position : undefined }),
      )
    else localStorage.removeItem(STORAGE)
  } catch {
    // Private mode or full storage: the queue lasts until the page closes.
  }
}

/** The song of entry `key` is at `seconds`: saved with the queue at most every 2 s. */
export function notePosition(key: string, seconds: number) {
  position = { key, seconds }
  if (Date.now() - savedAt < 2000) return
  savedAt = Date.now()
  save()
}

/** Loads the saved queue (and the queue panel) once and saves them on every change, as this device chose. */
export function persistQueue() {
  const choice = remember.get()
  try {
    if (!queue.get() && choice.queue) {
      const saved = restore(localStorage.getItem(STORAGE), (server) => !!entry(server))
      restoredAt = choice.position ? saved.position : null
      position = restoredAt
      queue.set(saved.queue)
      if (saved.queue && choice.panel && localStorage.getItem(PANEL) === 'open') queuePanel.set(true)
    }
  } catch {
    // Storage off: nothing to restore.
  }
  const savePanel = () => {
    try {
      if (remember.get().panel && queuePanel.get()) localStorage.setItem(PANEL, 'open')
      else localStorage.removeItem(PANEL)
    } catch {
      // Storage off.
    }
  }
  const unsubscribe = [queue.subscribe(save), remember.subscribe(save), queuePanel.subscribe(savePanel), remember.subscribe(savePanel)]
  // Leaving: where the song is now, not 2 s ago.
  addEventListener('pagehide', save)
  return () => {
    unsubscribe.forEach((stop) => stop())
    removeEventListener('pagehide', save)
  }
}
