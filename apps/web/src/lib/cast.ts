import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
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

/** What this device cast to another screen, and that screen's last report. */
export type Outgoing = { server: string; receiver: { id: number; name: string }; item: CastItem; state: CastState | null; heard: number }
export const casting = createStore<Outgoing | null>(null)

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
      const data = event.data as { receiver: number; state: CastState }
      casting.set((now) => (now && now.server === event.server && now.receiver.id === data.receiver ? { ...now, state: data.state, heard: Date.now() } : now))
      if (data.state.stopped) casting.set((now) => (now?.receiver.id === data.receiver ? null : now))
    }
  })
}

/** The household's screens on `server`. */
export const receivers = (server: string) => unwrap(api(server).GET('/api/v1/cast/receivers'))

/** Plays `item` on `receiver`; this device becomes the remote. */
export async function castTo(server: string, receiver: Receiver, item: CastItem, options: { start?: number; audio_stream?: number | null; subtitle_stream?: number | null } = {}) {
  await unwrap(api(server).POST('/api/v1/cast/{receiver}/play', { params: { path: { receiver: receiver.id } }, body: { item_id: item.id, ...options } }))
  casting.set({ server, receiver: { id: receiver.id, name: receiver.name }, item, state: null, heard: Date.now() })
}

/** Sends a command to the screen this device cast to. */
export async function control(command: CastControl) {
  const now = casting.get()
  if (!now) return
  await unwrap(api(now.server).POST('/api/v1/cast/{receiver}/control', { params: { path: { receiver: now.receiver.id } }, body: command }))
}

/** Stops the cast and closes the remote, even when the screen no longer answers. */
export async function stopCasting() {
  const now = casting.get()
  casting.set(null)
  if (now) await api(now.server).POST('/api/v1/cast/{receiver}/control', { params: { path: { receiver: now.receiver.id } }, body: { action: 'stop' } }).catch(() => {})
}
