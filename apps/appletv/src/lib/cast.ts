import type { Schemas } from '@lithium/api-client'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { storage } from './storage'
import { createStore } from './store'

export type CastControl = Schemas['CastControl']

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

/**
 * This TV accepts casting while signed in and allowed: it holds the server's event connection, announces
 * itself as a TV, opens the player on `cast.play` and hands `cast.control` to it.
 */
export function useCastReceiver(server: string | null, token: string | null) {
  const { allow, name } = receiverSettings.use()
  useEffect(() => {
    if (!server || !token || !allow) return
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
        current.send(JSON.stringify({ type: 'receiver', data: { name, kind: 'tv' } }))
      }
      current.onmessage = (message) => {
        let event: { type: string; data: unknown }
        try {
          event = JSON.parse(String(message.data))
        } catch {
          return
        }
        if (event.type === 'cast.play') {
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
