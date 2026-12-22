import { addQueued, afterEnd, append, currentEntry as current, type Entry, freshQueue as fresh, fromHere, insertNext, isCurrent, moveEntry, nextIndex, previousIndex, type Queue, type QueuePosition, type QueueRadio, type RadioSource, radioExclude, radioLow, radioQueue, refilled, type Repeat, restore, shuffleAll, shuffled, toEntries, unshuffle, unwrap, without } from '@lithium/core'
import { toast } from 'sonner'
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
  queueHeadings,
  type QueueRadio,
  type RadioSource,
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

/** A radio's next tracks on `server`, avoiding `exclude` (the ones just played, newest last). */
export async function radioEntries(server: string, source: RadioSource, exclude: number[] = []): Promise<Entry[]> {
  return toEntries(server, await unwrap(api(server).POST('/api/v1/radio/next', { body: { source, exclude } })))
}

// The store.

/** Whether the queue panel is open (the bar's queue button, Q). */
export const queuePanel = createStore(false)

export const queue = createStore<Queue | null>(null)
/** The queue's video plays on in the bar, small, rather than full screen (not kept: a restored queue comes back put away). */
export const minimized = createStore(false)
export const minimize = () => minimized.set(true)
export const expand = () => minimized.set(false)
/** The player's play/pause, set while it's mounted, so rows can pause what plays. */
export const playerToggle: { current: (() => void) | null } = { current: null }

/** Plays `entries` from `index`, replacing the queue; the current item toggles pause instead. */
export function playNow(entries: Entry[], index = 0) {
  const entry = entries[index]
  if (!entry) return
  const state = queue.get()
  if (isCurrent(state, entry) && !state?.closed && playerToggle.current) return playerToggle.current()
  queue.set((previous) => fresh(entries, index, previous))
  // Something the person picks opens full screen.
  minimized.set(false)
  // On a phone, a song the person picks opens the full-screen player (QueuePlayer closes it when it plays elsewhere).
  if (entry.item.kind === 'track' && isPhone()) openNowPlaying()
}
export const shufflePlay = (entries: Entry[]) => playNow(shuffled(entries))
/** Plays a radio (`title` names it in the bar) in place of the queue; false when it has nothing to play. */
export async function playRadio(server: string, source: RadioSource, title: string): Promise<boolean> {
  const entries = await radioEntries(server, source)
  const state = radioQueue(entries, { server, source, title })
  if (!state) {
    toast('Nothing to play on this radio yet.')
    return false
  }
  queue.set(state)
  if (isPhone()) openNowPlaying()
  return true
}
/** Plays a radio, saying what went wrong. */
export const startRadio = (server: string, source: RadioSource, title: string) => void playRadio(server, source, title).catch((e: Error) => toast.error(e.message))
export const playNext = (entries: Entry[]) => queue.set((state) => insertNext(state, entries))
export const addToQueue = (entries: Entry[]) => queue.set((state) => addQueued(state, entries))
/** The queue goes on with `entries` by itself (a path by sound): at its end, not the person's additions. */
export const continueWith = (entries: Entry[]) => queue.set((state) => append(state, entries))
export const remove = (keys: string[]) => queue.set((state) => state && without(state, keys))
export const move = (key: string, to: number) => queue.set((state) => state && moveEntry(state, key, to))
export const clearUpcoming = () => queue.set((state) => state && { ...state, items: state.items.slice(0, state.index + 1), original: undefined })
export const shuffleQueue = () => queue.set((state) => state && shuffleAll(state))
export const unshuffleQueue = () => queue.set((state) => state && unshuffle(state))
/** What the Repeat button does next. */
export const REPEAT_NEXT: Record<Repeat, Repeat> = { off: 'all', all: 'one', one: 'off' }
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

// Radios: more tracks as the queue runs low.

/** The radio asking for more now, so it asks once at a time. */
let refilling: QueueRadio | null = null

/** Asks the playing radio for its next tracks when 3 or fewer are left, and appends them. */
function refillRadio() {
  const state = queue.get()
  if (!state?.radio || !radioLow(state) || refilling === state.radio) return
  const radio = (refilling = state.radio)
  radioEntries(radio.server, radio.source, radioExclude(state))
    .then((entries) => queue.set((now) => (now?.radio === radio ? refilled(now, entries) : now)))
    .catch(() => {
      // Unreachable for now: asked again at the next change of the queue (the next track).
      queue.set((now) => (now?.radio === radio && now.waiting ? { ...now, waiting: false, paused: true } : now))
    })
    .finally(() => {
      if (refilling === radio) refilling = null
    })
}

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
        JSON.stringify({ items: state.items, index: state.index, repeat: state.repeat, original: state.original, radio: state.radio, position: at && position?.key === current(state)?.key ? position : undefined }),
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
  const unsubscribe = [queue.subscribe(save), queue.subscribe(refillRadio), remember.subscribe(save), queuePanel.subscribe(savePanel), remember.subscribe(savePanel)]
  // Leaving: where the song is now, not 2 s ago. Put away too: iOS closes a home-screen app it
  // suspended without a `pagehide`.
  const hidden = () => document.visibilityState === 'hidden' && save()
  addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', hidden)
  return () => {
    unsubscribe.forEach((stop) => stop())
    removeEventListener('pagehide', save)
    document.removeEventListener('visibilitychange', hidden)
  }
}
