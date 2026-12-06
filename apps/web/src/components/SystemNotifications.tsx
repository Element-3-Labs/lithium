import { useEffect } from 'react'
import { casting, incoming } from '@/lib/cast'
import { deviceName } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { moveServerGroups, notify } from '@/lib/notifications'
import { api, servers } from '@/lib/servers'

/**
 * System notifications for what happens away from the player: the person's notifications that
 * their servers send to this device (its This device channel), and casting. Playback ones come
 * from `useMediaSession`.
 */
export default function SystemNotifications() {
  useEvents((event) => {
    if (event.type !== 'notification') return
    const { key, title, body } = event.data as { key?: string; title?: string; body?: string }
    if (title) void notify('server', { title, body: body || undefined, tag: key })
  })

  // Once: the pop-ups this device showed for downloads, libraries and requests become its This
  // device channel on each server.
  useEffect(() => {
    void moveServerGroups(async () => {
      await Promise.allSettled(
        servers
          .get()
          .filter((s) => s.token || s.user)
          .map((s) => api(s.key).POST('/api/v1/me/channels', { body: { kind: 'device', name: deviceName() } })),
      )
    })
  }, [])

  // Casting from here starts or stops; a title sent to this device.
  useEffect(() => {
    let last = casting.get()
    const offCasting = casting.subscribe(() => {
      const now = casting.get()
      if (now && (!last || last.item.title !== now.item.title || last.receiver.name !== now.receiver.name))
        void notify('casting', { title: `Playing on ${now.receiver.name}`, body: now.item.title, tag: 'casting' })
      else if (!now && last) void notify('casting', { title: 'Stopped casting', body: last.item.title, tag: 'casting' })
      last = now
    })
    let lastIncoming = incoming.get()
    const offIncoming = incoming.subscribe(() => {
      const now = incoming.get()
      if (now && now !== lastIncoming) void notify('casting', { title: 'Sent to this device', body: now.item.title, tag: 'casting' })
      lastIncoming = now
    })
    return () => {
      offCasting()
      offIncoming()
    }
  }, [])

  return null
}
