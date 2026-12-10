import type { ApiClient } from '@lithium/api-client'
import {
  afterEnd,
  append,
  currentEntry,
  type Entry,
  freshQueue,
  fromHere,
  insertNext,
  isCurrent,
  moveEntry,
  nextIndex,
  previousIndex,
  type Queue,
  type QueuePosition,
  type Repeat,
  restore,
  type Sleep,
  shuffleAll,
  shuffled,
  toEntries,
  unshuffle,
  unwrap,
  without,
} from '@lithium/core'
import { storage } from './storage'
import { createStore } from './store'

/**
 * The play queue on this TV (web lib/queue.ts): the pure steps are core's, shared with the web; the
 * store, its actions and keeping it across restarts are here.
 */
export const queue = createStore<Queue | null>(null)
/** Whether the queue sheet is open (the bar's queue button). */
export const queuePanel = createStore(false)
/** Whether the full-screen player shows (web lib/nowPlaying.ts). */
export const nowPlaying = createStore(false)
/** The sleep timer (web lib/sleepTimer.ts): per device and not kept, a restart forgets it. */
export const sleepTimer = createStore<Sleep | null>(null)
/** The player's play/pause, set while it's mounted, so rows can pause what plays. */
export const playerToggle: { current: (() => void) | null } = { current: null }
/** A short message for the person (the web's toasts): nothing to play, an error. */
export const notice = createStore<string | null>(null)

/** The tracks or videos of an item or a library, in album order or shuffled. */
export async function playableOf(api: ApiClient, server: string, of: { item: number } | { library: number }, shuffle = false): Promise<Entry[]> {
  const query = { query: { shuffle } }
  const found =
    'item' in of
      ? await unwrap(api.GET('/api/v1/items/{id}/playable', { params: { path: { id: of.item }, ...query } }))
      : await unwrap(api.GET('/api/v1/libraries/{id}/playable', { params: { path: { id: of.library }, ...query } }))
  return toEntries(server, found)
}

/** Plays `entries` from `index`, replacing the queue; the current item toggles pause instead. */
export function playNow(entries: Entry[], index = 0) {
  const entry = entries[index]
  if (!entry) return
  const state = queue.get()
  if (isCurrent(state, entry) && !state?.closed && playerToggle.current) return playerToggle.current()
  queue.set((previous) => freshQueue(entries, index, previous))
}
export const shufflePlay = (entries: Entry[]) => playNow(shuffled(entries))
export const playNext = (entries: Entry[]) => queue.set((state) => insertNext(state, entries))
export const addToQueue = (entries: Entry[]) => queue.set((state) => append(state, entries))
/** The same entries again, as new ones (a track already in the queue added a second time). */
export const copies = (entries: Entry[]) => entries.map((e) => ({ ...e, key: `${e.key}+${Date.now()}` }))
export const remove = (keys: string[]) => queue.set((state) => state && without(state, keys))
export const move = (key: string, to: number) => queue.set((state) => state && moveEntry(state, key, to))
export const clearUpcoming = () => queue.set((state) => state && { ...state, items: state.items.slice(0, state.index + 1), original: undefined })
export const shuffleQueue = () => queue.set((state) => state && shuffleAll(state))
export const unshuffleQueue = () => queue.set((state) => state && unshuffle(state))
export const setRepeat = (repeat: Repeat) => queue.set((state) => state && { ...state, repeat })
export const playFrom = (index: number) => queue.set((state) => (state && index >= 0 && index < state.items.length ? fromHere(state, index) : state))
export const jump = (index: number) => queue.set((state) => (state && index >= 0 && index < state.items.length ? { ...state, index, paused: false, closed: false } : state))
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
/** Puts the player away, keeping the queue (a video playing in the queue's place). */
export const closePlayer = () => queue.set((state) => state && { ...state, paused: true, closed: true })
export const resume = () => queue.set((state) => state && { ...state, paused: false, closed: false })
export const stop = () => queue.set(null)

// Kept on this TV: the queue comes back, put away, after a restart.

const KEY = 'queue'
/** tvOS keeps no files for long: the queue goes in the keychain, its items trimmed to what the queue reads. */
const slim = (entry: Entry): Entry => {
  const { id, title, kind, length, poster_url, parent_id } = entry.item
  return { ...entry, item: { id, title, kind, length, poster_url, parent_id } as Entry['item'] }
}

/** Where the restored song starts, taken once by its player. */
let restoredAt: QueuePosition | null = null
/** The song of entry `key` starts at `seconds` (playback moved here from another app). */
export const startAt = (key: string, seconds: number) => void (restoredAt = { key, seconds })
/** Where the song playing is, saved with the queue now and then. */
let position: QueuePosition | null = null
let savedAt = 0
let loaded = false

function save() {
  if (!loaded) return
  const state = queue.get()
  const write = state
    ? storage.set(
        KEY,
        JSON.stringify({ items: state.items.map(slim), index: state.index, repeat: state.repeat, original: state.original?.map(slim), position: position?.key === currentEntry(state)?.key ? position : undefined }),
      )
    : storage.remove(KEY)
  // Storage failing: the queue lasts until the app closes.
  void write.catch(() => {})
}

/** The song of entry `key` is at `seconds`: saved with the queue at most every 2 s. */
export function notePosition(key: string, seconds: number) {
  position = { key, seconds }
  if (Date.now() - savedAt < 2000) return
  savedAt = Date.now()
  save()
}

/** Where the restored queue's song was (once, for entry `key`); nothing after that. */
export function takeRestoredAt(key: string): number | undefined {
  if (restoredAt?.key !== key) return undefined
  const seconds = restoredAt.seconds
  restoredAt = null
  return seconds
}

/** Loads the saved queue once (its songs on the server `server`, the one this TV knows), then saves every change. */
export async function loadQueue(server: string) {
  if (loaded) return
  loaded = true
  const saved = restore(await storage.get(KEY).catch(() => null), (on) => on === server)
  if (!queue.get()) {
    restoredAt = position = saved.position
    queue.set(saved.queue)
  }
  queue.subscribe(save)
}
