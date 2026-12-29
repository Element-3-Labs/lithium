import type { Schemas } from '@lithium/api-client'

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
  /** Added by the person (Play next, Add to queue), not by the queue itself. */
  queued?: true
}
export type Repeat = 'off' | 'all' | 'one'
/** A radio's source, as `POST /radio/next` takes it. */
export type RadioSource = Schemas['RadioSource']
/** The radio a queue plays: it asks `server` for more tracks as it runs low. */
export type QueueRadio = { server: string; source: RadioSource; title: string }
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
  /** A radio: endless, refilled as it runs low; anything played in its place ends it. */
  radio?: QueueRadio
  /** A radio's last track ended before more came: the next one appended plays at once. */
  waiting?: boolean
  /** The last change of entry went back (Previous, an earlier one picked): the full player's cover slides that way. */
  back?: boolean
}
/** Where the current song was: `{ key, seconds }` of its entry. */
export type QueuePosition = { key: string; seconds: number }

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

/** A queue playing `items` from `index` (clamped), keeping the previous queue's Repeat; null when empty. */
export const freshQueue = (items: Entry[], index = 0, previous?: Queue | null): Queue | null =>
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

const mine = (entries: Entry[]): Entry[] => entries.map((e) => ({ ...e, queued: true }))

function insertAt(state: Queue | null, at: number, entries: Entry[]): Queue | null {
  if (!state) return freshQueue(entries)
  return { ...state, items: [...state.items.slice(0, at), ...entries, ...state.items.slice(at)] }
}

/** The person's additions right after the current entry: where the queue's own tracks start. */
const afterMine = (state: Pick<Queue, 'items' | 'index'>): number => {
  let at = state.index + 1
  while (state.items[at]?.queued) at++
  return at
}

/** Play next: right after the current entry (or at the start of an empty queue). */
export const insertNext = (state: Queue | null, entries: Entry[]): Queue | null => insertAt(state, (state?.index ?? -1) + 1, mine(entries))

/** Add to queue: after the person's other additions, before the tracks the queue goes on with by itself. */
export const addQueued = (state: Queue | null, entries: Entry[]): Queue | null => insertAt(state, state ? afterMine(state) : 0, mine(entries))

/** The queue's own tracks at its end (a radio's or a path's): not the person's additions. */
export function append(state: Queue | null, entries: Entry[]): Queue | null {
  return state ? { ...state, items: [...state.items, ...entries] } : freshQueue(entries)
}

/** Without `keys`; removing the current entry plays the one after it. */
export function without(state: Queue, keys: string[]): Queue | null {
  const drop = new Set(keys)
  const items = state.items.filter((e) => !drop.has(e.key))
  if (!items.length) return null
  const current = state.items[state.index]!
  if (!drop.has(current.key)) return { ...state, items, index: items.indexOf(current) }
  const after = state.items.slice(state.index + 1).find((e) => !drop.has(e.key))
  return { ...state, items, index: after ? items.indexOf(after) : items.length - 1, paused: !after || state.paused, back: !after }
}

/** Plays the entry at `index` and drops everything before it (the unshuffle order keeps the rest). */
export function fromHere(state: Queue, index: number): Queue {
  const items = state.items.slice(index)
  const kept = new Set(items.map((e) => e.key))
  return { ...state, items, index: 0, paused: false, closed: false, back: false, original: state.original?.filter((e) => kept.has(e.key)) }
}

/** Moves the entry `key` to `to` (clamped); the current entry stays current. */
export function moveEntry(state: Queue, key: string, to: number): Queue {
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
/**
 * Where the queue goes on after the video it plays, video `id` on `server`, when the next entry is a
 * video too (a shuffled library or playlist of films, episodes or other videos): the video player
 * plays it after this one. Null when that video isn't the queue's current entry, or nothing video follows.
 */
export function nextVideo(state: Queue | null, server: string, id: number): number | null {
  const current = state?.items[state.index]
  if (!state || !current || current.server !== server || current.item.id !== id) return null
  const to = nextIndex(state)
  const next = to == null ? undefined : state.items[to]
  return next && !next.preview && next.item.kind !== 'track' && next.item.kind !== 'station' ? to : null
}

export function previousIndex(state: Queue): number | null {
  if (state.index > 0) return state.index - 1
  return state.repeat === 'all' ? state.items.length - 1 : null
}

/** After the current entry played to its end: again (Repeat one), the next, or stop there, paused (a radio waits for more instead). */
export function afterEnd(state: Queue): Queue {
  if (state.repeat === 'one') return { ...state, round: (state.round ?? 0) + 1, paused: false }
  const next = nextIndex(state)
  if (next == null) return state.radio ? { ...state, waiting: true } : { ...state, paused: true }
  return { ...state, index: next, paused: false, back: false }
}

/** Plays the entry at `index` (out of range: no change). Next and Previous say which way they go: Repeat all wraps. */
export function jumpTo(state: Queue, index: number, back = index < state.index): Queue {
  return index >= 0 && index < state.items.length ? { ...state, index, paused: false, closed: false, back } : state
}

// Radios.

/** A radio asks for more when this many tracks or fewer are left after the current one. */
export const RADIO_LOW = 3
/** The tracks a radio sends back as just played (newest last). */
export const RADIO_EXCLUDE = 100

/** A queue playing a radio's first `entries`: no shuffle or repeat. Null when empty. */
export const radioQueue = (entries: Entry[], radio: QueueRadio): Queue | null => (entries.length ? { items: entries, index: 0, paused: false, repeat: 'off', radio } : null)

/** Whether a radio queue should ask for more now. */
export const radioLow = (state: Queue | null): boolean => !!state?.radio && state.items.length - state.index - 1 <= RADIO_LOW

/** The track ids a radio's next tracks must avoid: its last ones, newest last. */
export const radioExclude = (state: Queue): number[] => state.items.slice(-RADIO_EXCLUDE).map((e) => e.item.id)

/** The radio's next `entries` appended; a radio that was waiting moves on to the first of them (none: it stops, paused). */
export function refilled(state: Queue, entries: Entry[]): Queue {
  if (!entries.length) return state.waiting ? { ...state, waiting: false, paused: true } : state
  const items = [...state.items, ...entries]
  // Waiting at its last track (not moved back since): on to the first new one.
  return state.waiting && state.index === state.items.length - 1 ? { ...state, items, index: state.items.length, paused: false, waiting: false, back: false } : { ...state, items }
}

/**
 * What comes after the current entry, in two parts: the person's additions right after it
 * (`mine`), then what the queue goes on with (`then`), `from` the radio, album or artist they all
 * share (null: no one name). Indexes are into `state.items`.
 */
export function queueSections(state: Pick<Queue, 'items' | 'index' | 'radio'> | null): { mine: number[]; then: number[]; from: string | null } {
  if (!state) return { mine: [], then: [], from: null }
  const split = afterMine(state)
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i)
  const then = range(split, state.items.length)
  const rest = then.map((i) => state.items[i]!)
  const shared = (of: (e: Entry) => string | null | undefined) => {
    const first = rest[0] && of(rest[0])
    return first && rest.every((e) => of(e) === first) ? first : null
  }
  return { mine: range(state.index + 1, split), then, from: state.radio?.title ?? (rest.length ? (shared((e) => e.album) ?? shared((e) => e.artist)) : null) }
}

/** The queue list's headings, by the index of the entry they go above. */
export function queueHeadings(state: Pick<Queue, 'items' | 'index' | 'radio'> | null): Map<number, string> {
  const { mine, then, from } = queueSections(state)
  const headings = new Map<number, string>()
  if (mine.length) headings.set(mine[0]!, 'Next in queue')
  if (then.length) headings.set(then[0]!, `${mine.length ? 'Then' : 'Next'}${from ? `, from ${from}` : ''}`)
  return headings
}

/** Under the title: artist and album. */
export const entryLine = (entry: Entry) => [entry.artist, entry.album].filter(Boolean).join(' · ') || undefined
/** The entry's picture: its own, else its album's. */
export const entryPoster = (entry: Entry) => entry.item.poster_url ?? entry.poster ?? (entry.albumId ? `/api/v1/items/${entry.albumId}/images/poster?v=0` : null)

export const currentEntry = (state: Queue | null) => state?.items[state.index]
/** Whether `entry` (by server and item) is the one the player has. */
export function isCurrent(state: Queue | null, entry: Pick<Entry, 'server' | 'item'>): boolean {
  const now = currentEntry(state)
  return !!now && now.server === entry.server && now.item.id === entry.item.id
}

/**
 * The saved queue and where its song was, or nulls when there is none, it's unreadable, or its song
 * is on a server this device no longer knows (forgotten, or its key renewed): it couldn't play.
 */
export function restore(saved: string | null, known: (server: string) => boolean = () => true): { queue: Queue | null; position: QueuePosition | null } {
  try {
    const value = JSON.parse(saved ?? 'null') as (Queue & { position?: QueuePosition }) | null
    if (!value || !Array.isArray(value.items) || !value.items.length || typeof value.index !== 'number') return { queue: null, position: null }
    if (!known(value.items[value.index]?.server ?? '')) return { queue: null, position: null }
    const restored = { ...freshQueue(value.items, value.index)!, repeat: value.repeat ?? 'off', original: value.original, paused: true, closed: true, ...(value.radio && { radio: value.radio }) }
    const at = value.position
    const position = at && typeof at.seconds === 'number' && at.seconds >= 0 && currentEntry(restored)?.key === at.key ? { key: at.key, seconds: at.seconds } : null
    return { queue: restored, position }
  } catch {
    return { queue: null, position: null }
  }
}

// The sleep timer.

/** The sleep timer: at a time (fading out over the last seconds), or at the end of the song or album. */
export type Sleep = { at: number } | { end: 'song' | 'album' }

/** The music fades out over this long before a timed stop. */
export const SLEEP_FADE_MS = 10_000
/** The timed stops the sleep timer offers, in minutes. */
export const SLEEP_MINUTES = [15, 30, 45, 60]

export const sleepIn = (minutes: number, now = Date.now()): Sleep => ({ at: now + minutes * 60_000 })

/** Whether the queue stops (paused) once `current` ends, given what would follow it. */
export function sleepsAfter(sleep: Sleep | null, current: Pick<Entry, 'albumId'>, following?: Pick<Entry, 'albumId'>): boolean {
  if (!sleep || !('end' in sleep)) return false
  if (sleep.end === 'song') return true
  return following?.albumId == null || following.albumId !== current.albumId
}

/** The music's share of its volume at `now`: 1 until the fade, then down to 0 at the stop. */
export const sleepGain = (sleep: Sleep | null, now = Date.now()) => (sleep && 'at' in sleep ? Math.min(1, Math.max(0, (sleep.at - now) / SLEEP_FADE_MS)) : 1)

/** What the timer button says: the minutes left, or which end it waits for. */
export function sleepLabel(sleep: Sleep | null, now = Date.now()): string {
  if (!sleep) return 'Sleep timer'
  if ('end' in sleep) return sleep.end === 'song' ? 'Stops after this song' : 'Stops after this album'
  return `Stops in ${Math.max(1, Math.ceil((sleep.at - now) / 60_000))} min`
}

// Lyrics.

/** The synced line sung at `ms`: the last one started, or -1 before the first. */
export function currentLine(lines: { at_ms: number }[], ms: number): number {
  let found = -1
  for (const [index, line] of lines.entries()) {
    if (line.at_ms > ms) break
    found = index
  }
  return found
}
