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

/** The jobs server `server` lets an admin turn off, and whether each is on; none on a server too old to have them. */
export const jobSwitches = (server: string): Promise<Schemas['JobSwitch'][]> => unwrap(api(server).GET('/api/v1/settings/jobs')).catch(() => [])

/** Whether job `id` is turned off for good on server `server`. */
export const jobOff = async (server: string, id: string) => (await jobSwitches(server)).some((job) => job.id === id && !job.enabled)

const HOW: Record<Schemas['PlayingHow'], string> = {
  converting: 'Converting',
  repackaging: 'Direct stream',
  direct: 'Direct play',
  read: 'Reading the file',
}

/** The line under something playing: "Alex · Living room TV · Converting · 12 s ago". */
export function playingDetail(p: Schemas['PlayingNow']): string {
  const ago = p.idle_seconds < 5 ? 'just now' : p.idle_seconds < 60 ? `${p.idle_seconds} s ago` : `${Math.floor(p.idle_seconds / 60)} min ago`
  return [p.user, p.device, HOW[p.how], ago].filter(Boolean).join(' · ')
}
