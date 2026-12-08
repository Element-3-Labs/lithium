import { afterEnd, append, currentEntry as current, type Entry, freshQueue as fresh, fromHere, insertNext, isCurrent, moveEntry, nextIndex, previousIndex, type Queue, type QueuePosition, type Repeat, restore, shuffleAll, shuffled, toEntries, unshuffle, unwrap, without } from '@lithium/core'
import { openNowPlaying } from './nowPlaying'
import { isPhone } from './phone'
import { api, entry } from './servers'
import { remember } from './remember'
import { createStore } from './store'

/** Music kinds: no "watched" for them. */
export { isMusic, isQueueable } from '@lithium/core'
// The pure steps live in @lithium/core (shared with the Apple TV app).
export {
  afterEnd,
  append,
  currentEntry as current,
  type Entry,
  entryLine,
  entryPoster,
  fromHere,
  insertNext,
  isCurrent,
  moveEntry as moved,
  nextIndex,
  previewEntry,
  previousIndex,
  type Queue,
  type Repeat,
  restore,
  shuffleAll,
  shuffled,
  toEntries,
  unshuffle,
  without,
} from '@lithium/core'

/** The tracks or videos of an item or a library, in album order or shuffled. */
export async function playableOf(server: string, of: { item: number } | { library: number }, shuffle = false): Promise<Entry[]> {
  const query = { query: { shuffle } }
  const found =
    'item' in of
      ? await unwrap(api(server).GET('/api/v1/items/{id}/playable', { params: { path: { id: of.item }, ...query } }))
      : await unwrap(api(server).GET('/api/v1/libraries/{id}/playable', { params: { path: { id: of.library }, ...query } }))
  return toEntries(server, found)
}

// The store.

/** Whether the queue panel is open (the bar's queue button, Q). */
export const queuePanel = createStore(false)

export const queue = createStore<Queue | null>(null)
/** The player's play/pause, set while it's mounted, so rows can pause what plays. */
export const playerToggle: { current: (() => void) | null } = { current: null }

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
export const move = (key: string, to: number) => queue.set((state) => state && moveEntry(state, key, to))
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

type Position = QueuePosition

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
