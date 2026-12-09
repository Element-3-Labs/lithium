import type { Schemas } from '@lithium/api-client'
import { type Entry, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { shell } from './connection'
import { announce, useEvents } from './events'
import { api } from './servers'
import { createStore } from './store'

export type CastControl = Schemas['CastControl']
export type CastState = Schemas['CastState']
export type Receiver = Schemas['Receiver']
export type CastItem = { id: number; kind: string; title: string; poster_url?: string | null }

/** Something another device cast to this screen (the `cast.play` event), playing here. */
export type Incoming = {
  server: string
  grant: string
  item: CastItem
  start: number
  audio_stream: number | null
  subtitle_stream: number | null
  from: { user: string; device: string }
}
export const incoming = createStore<Incoming | null>(null)
/** Set by the player of `incoming`: applies a `cast.control` command. */
export const castControl: { current: ((command: CastControl) => void) | null } = { current: null }

/** Lithium screens, and the devices each platform casts to natively. */
export type CastKind = 'lithium' | 'airplay' | 'googlecast' | 'remote'

/** What the remote bar shows: a Lithium screen's report, or a device's own state. */
export type RemoteState = {
  position: number
  duration: number
  paused: boolean
  volume: number
  audio_stream?: number | null
  subtitle_stream?: number | null
  audio_tracks?: CastState['audio_tracks']
  subtitle_tracks?: CastState['subtitle_tracks']
}

/** Drives what this device cast: the remote bar's commands go through it. */
export type CastDriver = {
  send: (command: CastControl) => Promise<void>
  stop: () => Promise<void>
  /** It reports on its own while alive (a Lithium screen); silence then means it's gone. */
  reports: boolean
}

/** A queue of tracks cast to a speaker: its tracks, and the one playing. */
export type CastQueue = { entries: Entry[]; index: number }

/** What this device cast elsewhere, and its last state. */
export type Outgoing = { kind: CastKind; server: string; receiver: { id: number | null; name: string }; item: CastItem; queue?: CastQueue; state: RemoteState | null; heard: number; driver: CastDriver }
export const casting = createStore<Outgoing | null>(null)

/** A device's new state, for the bar (ignored once another cast replaced `driver`'s). */
export function deviceState(driver: CastDriver, state: RemoteState) {
  casting.set((now) => (now?.driver === driver ? { ...now, state, heard: Date.now() } : now))
}

/** The device's cast ended on its own (stopped from its remote, or it failed). */
export function deviceEnded(driver: CastDriver) {
  casting.set((now) => (now?.driver === driver ? null : now))
}

/** Saves progress every 10 seconds, on pause or play, and at the end; for casts the sender drives. */
export function progressSaver(save: (position: number, duration: number) => void, clock = Date.now) {
  let last = -Infinity
  let wasPaused: boolean | null = null
  return (state: { position: number; duration: number; paused: boolean }, ended = false) => {
    if (!state.duration) return
    const changed = ended || (wasPaused !== null && wasPaused !== state.paused)
    wasPaused = state.paused
    if (!changed && clock() - last < 10_000) return
    last = clock()
    save(Math.min(state.position, state.duration), state.duration)
  }
}

const ALLOW_KEY = 'lithium-cast-receiver'
const NAME_KEY = 'lithium-cast-name'

/** Casting to this screen: on in the TV and desktop apps, off in browsers, unless the person chose. */
export function allowedByDefault(stored: string | null, inShell: boolean): boolean {
  return stored === null ? inShell : stored === 'true'
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage off: the choice lasts until the page closes.
  }
}

/** "Allow casting to this screen" and the screen's name (empty: the device's own name). */
export const receiverSettings = createStore({ allow: allowedByDefault(read(ALLOW_KEY), !!shell()), name: read(NAME_KEY) ?? '' })
export function setReceiverSettings(next: { allow: boolean; name: string }) {
  write(ALLOW_KEY, String(next.allow))
  write(NAME_KEY, next.name)
  receiverSettings.set(next)
}

function receiverKind(): 'tv' | 'desktop' | 'browser' {
  const current = shell()
  return !current ? 'browser' : current.tv ? 'tv' : 'desktop'
}

/** A receiver reports at least this often while playing (and at once on a change). */
export const REPORT_EVERY = 2000
export const reportDue = (last: number, now: number, changed: boolean) => changed || now - last >= REPORT_EVERY

/** The remote says the screen isn't answering after this long without a report. */
export const SILENT_AFTER = 15_000

/** Where the screen is now, from its last report (`heard` ms ago) while it plays. */
export function livePosition(state: { position: number; duration: number; paused: boolean }, heard: number, now: number): number {
  const moved = state.paused ? 0 : Math.max(0, now - heard) / 1000
  return Math.min(state.position + moved, state.duration || Infinity)
}

/**
 * Casting on this device, mounted once: announces it as a receiver while allowed, opens what's
 * cast to it, applies commands, and follows the state of what it cast elsewhere.
 */
export function useCasting() {
  const { allow, name } = receiverSettings.use()
  useEffect(() => announce(allow ? { name, kind: receiverKind() } : null), [allow, name])
  useEvents((event) => {
    if (event.type === 'cast.play') incoming.set({ ...(event.data as Omit<Incoming, 'server'>), server: event.server })
    else if (event.type === 'cast.control') castControl.current?.(event.data as CastControl)
    else if (event.type === 'cast.state') {
      const data = event.data as { receiver: number; index?: number; state: CastState }
      const ours = (now: Outgoing | null) => now?.kind === 'lithium' && now.server === event.server && now.receiver.id === data.receiver
      casting.set((now) => (now && ours(now) ? { ...now, ...atIndex(now, data.index), state: data.state, heard: Date.now() } : now))
      if (data.state.stopped) casting.set((now) => (ours(now) ? null : now))
    }
  })
}

/** The household's screens on `server`. */
export const receivers = (server: string) => unwrap(api(server).GET('/api/v1/cast/receivers'))

export type CastOptions = { start?: number; audio_stream?: number | null; subtitle_stream?: number | null }

/** The queue at `index` (a speaker moved to another track): that track is the item shown. */
function atIndex(now: Outgoing, index: number | undefined): Partial<Outgoing> {
  const entry = index == null ? undefined : now.queue?.entries[index]
  return entry && now.queue ? { queue: { ...now.queue, index: index! }, item: entry.item } : {}
}

/** The tracks of `queue` a speaker on `server` plays (this server's, no previews), and where `item` is among them. */
export function speakerQueue(server: string, queue: CastQueue, item: CastItem): CastQueue | undefined {
  const entries = queue.entries.filter((e) => e.server === server && e.item.kind === 'track' && !e.preview)
  const current = queue.entries[queue.index]
  const index = current ? entries.indexOf(current) : -1
  if (!current || index < 0 || current.item.id !== item.id) return undefined
  // The server takes 500 tracks: from this one on, after as many before it as fit.
  const from = Math.max(0, Math.min(index, entries.length - 500))
  return { entries: entries.slice(from, from + 500), index: index - from }
}

/** Plays `item` on receiver `receiver` (a speaker: the whole `queue`); this device becomes the remote. */
export async function castTo(server: string, receiver: Receiver, item: CastItem, options: CastOptions = {}, queue?: CastQueue) {
  const tracks = queue && speakerQueue(server, queue, item)
  const body = { item_id: item.id, ...options, ...(tracks ? { queue: { items: tracks.entries.map((e) => e.item.id), index: tracks.index } } : {}) }
  await unwrap(api(server).POST('/api/v1/cast/{receiver}/play', { params: { path: { receiver: receiver.id } }, body }))
  const send = (body: CastControl) => unwrap(api(server).POST('/api/v1/cast/{receiver}/control', { params: { path: { receiver: receiver.id } }, body })).then(() => {})
  const driver: CastDriver = { send, stop: () => send({ action: 'stop' }), reports: true }
  casting.set({ kind: 'lithium', server, receiver: { id: receiver.id, name: receiver.name }, item, queue: tracks, state: null, heard: Date.now(), driver })
}

/** Sends a command to what this device cast. */
export async function control(command: CastControl) {
  await casting.get()?.driver.send(command)
}

/** Stops the cast and closes the remote, even when the target no longer answers. */
export async function stopCasting() {
  const now = casting.get()
  casting.set(null)
  await now?.driver.stop().catch(() => {})
}
