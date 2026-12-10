import type { ApiClient, Schemas } from '@lithium/api-client'
import { type Entry, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { storage } from './storage'
import { createStore } from './store'

export type CastControl = Schemas['CastControl']
export type CastState = Schemas['CastState']
export type Receiver = Schemas['Receiver']

/** Set by the play screen while it plays something cast here: applies the caster's commands. */
export const castControl: { current: ((command: CastControl) => void) | null } = { current: null }

/** What a `cast.play` event carries. */
type CastPlay = {
  grant: string
  item: { id: number; title: string }
  start: number
  audio_stream: number | null
  subtitle_stream: number | null
  from: { user: string; device: string }
}

/** The server's events URL (`ws(s)://…/api/v1/events`). */
export const eventsUrl = (server: string) => `${server.replace(/^http/, 'ws')}/api/v1/events`

/** Reconnect delay after `attempt` failures: 1 s doubling, at most 30 s. */
export const retryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000)

/** Settings → Devices → Casting to this screen (web lib/cast.ts): on by default on a TV, and the name people see. */
export const receiverSettings = createStore({ allow: true, name: '' })

/** Reads this TV's choice (once, at launch). */
export async function loadReceiverSettings() {
  const [allow, name] = await Promise.all([storage.get('castAllow'), storage.get('castName')]).catch(() => [null, null])
  receiverSettings.set({ allow: allow !== 'false', name: name ?? '' })
}

export function setReceiverSettings(next: { allow: boolean; name: string }) {
  receiverSettings.set(next)
  void Promise.all([storage.set('castAllow', String(next.allow)), storage.set('castName', next.name)]).catch(() => {})
}

// Music this TV sent to a speaker or a DLNA TV (web lib/cast.ts `casting`): the bar along the bottom is its remote.

/** A queue of tracks cast to a speaker: its tracks, and the one playing. */
export type CastQueue = { entries: Entry[]; index: number }
/** What this TV cast, and the speaker's last report (`heard` then). */
export type Outgoing = { api: ApiClient; receiver: { id: number; name: string }; item: Entry['item']; queue: CastQueue; state: CastState | null; heard: number }
export const casting = createStore<Outgoing | null>(null)

/** Who plays a queue: the server's renderers (speakers, DLNA TVs), not this TV (web CastButton `plays`). */
export const playsQueue = (receiver: Receiver) => !receiver.this_device && (receiver.kind === 'dlna' || receiver.kind === 'speaker')

/** The remote says the speaker isn't answering after this long without a report. */
export const SILENT_AFTER = 15_000

/** Where the speaker is now, from its last report (`heard` ms ago) while it plays. */
export function livePosition(state: { position: number; duration: number; paused: boolean }, heard: number, now: number): number {
  const moved = state.paused ? 0 : Math.max(0, now - heard) / 1000
  return Math.min(state.position + moved, state.duration || Infinity)
}

/** The tracks of `queue` a speaker on `server` plays (this server's, no previews), and where its current one is among them. */
export function speakerQueue(server: string, queue: CastQueue): CastQueue | undefined {
  const entries = queue.entries.filter((e) => e.server === server && e.item.kind === 'track' && !e.preview)
  const current = queue.entries[queue.index]
  const index = current ? entries.indexOf(current) : -1
  if (index < 0) return undefined
  // The server takes 500 tracks: from this one on, after as many before it as fit.
  const from = Math.max(0, Math.min(index, entries.length - 500))
  return { entries: entries.slice(from, from + 500), index: index - from }
}

/** Plays `queue` on `receiver` from `start` seconds into its current track; this TV becomes the remote. */
export async function castQueue(api: ApiClient, server: string, receiver: Receiver, queue: CastQueue, start: number) {
  const tracks = speakerQueue(server, queue)
  const item = tracks?.entries[tracks.index]?.item
  if (!tracks || !item) throw new Error('This song can’t play there.')
  await unwrap(api.POST('/api/v1/cast/{receiver}/play', { params: { path: { receiver: receiver.id } }, body: { item_id: item.id, start, queue: { items: tracks.entries.map((e) => e.item.id), index: tracks.index } } }))
  casting.set({ api, receiver: { id: receiver.id, name: receiver.name }, item, queue: tracks, state: null, heard: Date.now() })
}

/** Sends a command to what this TV cast. */
export async function control(command: CastControl) {
  const now = casting.get()
  if (now) await unwrap(now.api.POST('/api/v1/cast/{receiver}/control', { params: { path: { receiver: now.receiver.id } }, body: command }))
}

/** Stops the cast and closes the remote, even when the speaker no longer answers. */
export async function stopCasting() {
  const now = casting.get()
  casting.set(null)
  if (now) await unwrap(now.api.POST('/api/v1/cast/{receiver}/control', { params: { path: { receiver: now.receiver.id } }, body: { action: 'stop' } })).catch(() => {})
}

/** A speaker's report (`cast.state`): its state, and where it is in the queue; a stopped one ends the cast. */
export function castReport(data: { receiver: number; index?: number; state: CastState }, now = Date.now()) {
  casting.set((cast) => {
    if (cast?.receiver.id !== data.receiver) return cast
    if (data.state.stopped) return null
    const entry = data.index == null ? undefined : cast.queue.entries[data.index]
    return { ...cast, ...(entry && { item: entry.item, queue: { ...cast.queue, index: data.index! } }), state: data.state, heard: now }
  })
}

/**
 * The server's event connection while signed in: allowed, this TV accepts casting (it announces itself
 * as a TV, opens the player on `cast.play` and hands `cast.control` to it); always, it follows what it
 * cast to a speaker (`cast.state`).
 */
export function useCastReceiver(server: string | null, token: string | null) {
  const { allow, name } = receiverSettings.use()
  useEffect(() => {
    if (!server || !token) return
    let socket: WebSocket | null = null
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const open = () => {
      // The token travels as a subprotocol, as in the web app (see the server's events.rs).
      const current = new WebSocket(eventsUrl(server), ['lithium', `bearer.${token}`])
      socket = current
      current.onopen = () => {
        attempt = 0
        if (allow) current.send(JSON.stringify({ type: 'receiver', data: { name, kind: 'tv' } }))
      }
      current.onmessage = (message) => {
        let event: { type: string; data: unknown }
        try {
          event = JSON.parse(String(message.data))
        } catch {
          return
        }
        if (event.type === 'cast.state') castReport(event.data as Parameters<typeof castReport>[0])
        else if (!allow) return
        else if (event.type === 'cast.play') {
          const cast = event.data as CastPlay
          router.push({
            pathname: '/play/[file]',
            params: { file: 'cast', grant: cast.grant, item: String(cast.item.id), title: cast.item.title, start: String(cast.start), audio: String(cast.audio_stream ?? ''), subtitle: String(cast.subtitle_stream ?? ''), from: `${cast.from.user} · ${cast.from.device}` },
          })
        } else if (event.type === 'cast.control') castControl.current?.(event.data as CastControl)
      }
      current.onclose = () => {
        if (closed) return
        timer = setTimeout(open, retryDelay(attempt++))
      }
    }
    open()
    return () => {
      closed = true
      clearTimeout(timer)
      socket?.close()
    }
  }, [server, token, allow, name])
}
