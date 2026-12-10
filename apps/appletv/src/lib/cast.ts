import type { Schemas } from '@lithium/api-client'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { announce, useEvents, useEventSocket } from './events'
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
 * Holds the server's event connection while signed in (lib/events.ts) and, while allowed, accepts
 * casting: it announces itself as a TV, opens the player on `cast.play` and hands `cast.control` to it.
 */
export function useCastReceiver(server: string | null, token: string | null) {
  const { allow, name } = receiverSettings.use()
  useEventSocket(server, token)
  useEffect(() => {
    if (!server || !token || !allow) return
    announce({ name, kind: 'tv' })
    return () => announce(null)
  }, [server, token, allow, name])
  useEvents((event) => {
    if (!receiverSettings.get().allow) return
    if (event.type === 'cast.play') {
      const cast = event.data as unknown as CastPlay
      router.push({
        pathname: '/play/[file]',
        params: { file: 'cast', grant: cast.grant, item: String(cast.item.id), title: cast.item.title, start: String(cast.start), audio: String(cast.audio_stream ?? ''), subtitle: String(cast.subtitle_stream ?? ''), from: `${cast.from.user} · ${cast.from.device}` },
      })
    } else if (event.type === 'cast.control') castControl.current?.(event.data as unknown as CastControl)
  })
}
