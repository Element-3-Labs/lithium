import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useRef } from 'react'
import { casting, incoming } from '@/lib/cast'
import { useEvents } from '@/lib/events'
import { libraries } from '@/lib/libraries'
import { notify } from '@/lib/notifications'
import { api, entry, isAdminOf, servers } from '@/lib/servers'

type RequestState = Schemas['TitleRequest']['state']

/**
 * System notifications for what happens away from the player: downloads (admins), new titles in
 * a library, the user's requests, and casting. Playback ones come from `useMediaSession`.
 */
export default function SystemNotifications() {
  // The user's requests as last seen, per server, so only a change notifies.
  const known = useRef(new Map<string, Map<number, RequestState>>())

  useEvents((event) => {
    const { server, data } = event
    if (event.type === 'download.imported' && isAdminOf(entry(server))) {
      void unwrap(api(server).GET('/api/v1/downloads'))
        .then((list) => {
          const download = list.downloads.find((d) => d.id === data.id)
          if (!download) return
          const title = download.wanted_title ?? download.name
          void notify('downloads', data.error ? { title: 'Download failed', body: title } : { title: 'Downloaded', body: download.library_name ? `${title} · ${download.library_name}` : title })
        })
        .catch(() => {})
    }
    // Stuck or failed: worth a look.
    if ((event.type === 'download.stalled' || event.type === 'download.failed') && isAdminOf(entry(server))) {
      void unwrap(api(server).GET('/api/v1/downloads'))
        .then((list) => {
          const download = list.downloads.find((d) => d.id === data.id)
          if (!download) return
          const name = download.release_title ?? download.name
          void notify('downloads', event.type === 'download.failed' ? { title: 'Download failed', body: name } : { title: 'Download stuck: no peers', body: name, tag: `stalled-${download.id}` })
        })
        .catch(() => {})
    }
    // One with no library to go to is never imported: it says so when it finishes (streams aren't listed).
    if (event.type === 'download.completed' && isAdminOf(entry(server))) {
      void unwrap(api(server).GET('/api/v1/downloads'))
        .then((list) => {
          const download = list.downloads.find((d) => d.id === data.id)
          if (download && !download.wanted_id) void notify('downloads', { title: 'Downloaded', body: download.release_title ?? download.name })
        })
        .catch(() => {})
    }
    if (event.type === 'library.scan' && data.state === 'finished' && typeof data.added === 'number' && data.added > 0) {
      const library = libraries.list.get().find((l) => l.server === server && l.id === data.library_id)
      void notify('library', { title: `${data.added} new ${data.added === 1 ? 'title' : 'titles'}`, body: library?.name, tag: `library-${data.library_id}` })
    }
    if (event.type === 'request.changed') {
      void unwrap(api(server).GET('/api/v1/requests'))
        .then((mine) => {
          const seen = known.current.get(server) ?? new Map<number, RequestState>()
          for (const request of mine) {
            const before = seen.get(request.id)
            seen.set(request.id, request.state)
            if (!before || before === request.state) continue
            if (request.state === 'available') void notify('requests', { title: 'Your request is available', body: request.title })
            else if (request.state === 'accepted') void notify('requests', { title: 'Your request was accepted', body: request.title })
          }
          known.current.set(server, seen)
        })
        .catch(() => {})
    }
  })

  // Requests as they are when the app opens: later changes compare to these.
  useEffect(() => {
    for (const { key } of servers.get().filter((s) => s.token || s.user)) {
      void unwrap(api(key).GET('/api/v1/requests'))
        .then((mine) => known.current.set(key, new Map(mine.map((r) => [r.id, r.state]))))
        .catch(() => {})
    }
  }, [])

  // Casting from here starts or stops; a title sent to this device.
  useEffect(() => {
    let last = casting.get()
    const offCasting = casting.subscribe(() => {
      const now = casting.get()
      if (now && (!last || last.item.title !== now.item.title || last.receiver.name !== now.receiver.name))
        void notify('requests', { title: `Playing on ${now.receiver.name}`, body: now.item.title, tag: 'casting' })
      else if (!now && last) void notify('requests', { title: 'Stopped casting', body: last.item.title, tag: 'casting' })
      last = now
    })
    let lastIncoming = incoming.get()
    const offIncoming = incoming.subscribe(() => {
      const now = incoming.get()
      if (now && now !== lastIncoming) void notify('requests', { title: 'Sent to this device', body: now.item.title, tag: 'casting' })
      lastIncoming = now
    })
    return () => {
      offCasting()
      offIncoming()
    }
  }, [])

  return null
}
