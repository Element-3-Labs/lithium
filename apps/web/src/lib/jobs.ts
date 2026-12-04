import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useEvents } from './events'
import { api } from './servers'
import { createStore } from './store'

/** Each server's background jobs (admins only; `forbidden` for others, so it isn't asked again). */
const lists = createStore<Record<string, Schemas['JobList'] | 'forbidden'>>({})
const loading = new Set<string>()

function load(server: string) {
  if (loading.has(server) || lists.get()[server] === 'forbidden') return
  loading.add(server)
  void unwrap(api(server).GET('/api/v1/activity'))
    .then((list) => lists.set((all) => ({ ...all, [server]: list })))
    .catch(() => lists.set((all) => ({ ...all, [server]: 'forbidden' })))
    .finally(() => loading.delete(server))
}

/** Server `server`'s jobs, kept live by its events; null until known, or when it isn't the person's to see. */
export function useJobs(server: string): Schemas['JobList'] | null {
  const list = lists.use()[server]
  useEffect(() => load(server), [server])
  useEvents((event) => {
    if (event.server === server && event.type === 'activity') load(server)
  })
  return list && list !== 'forbidden' ? list : null
}
