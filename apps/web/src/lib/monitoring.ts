import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { api } from './servers'
import { createStore } from './store'

type Item = Schemas['Item']

/** The kinds that can be monitored: a title's wanted entry, an artist followed for new albums. */
export const MONITORED_KINDS = ['movie', 'show', 'album', 'artist']

/** Changes made here since items were loaded, by `server:id`: menus and the selection bar follow them. */
export const monitorChanges = createStore<Record<string, boolean>>({})

/** Whether `item` is monitored, as last known; null when it can't be or the person isn't told (not an admin). */
export const monitoredNow = (server: string, item: Pick<Item, 'id' | 'kind' | 'monitored'>): boolean | null =>
  MONITORED_KINDS.includes(item.kind) ? (monitorChanges.get()[`${server}:${item.id}`] ?? item.monitored ?? null) : null

/** Monitors `item` or stops; what the server says it is now is remembered. */
export async function setMonitored(server: string, id: number, monitored: boolean): Promise<boolean> {
  const now = await unwrap(api(server).PUT('/api/v1/items/{id}/monitoring', { params: { path: { id } }, body: { monitored } }))
  monitorChanges.set((all) => ({ ...all, [`${server}:${id}`]: now.monitored }))
  return now.monitored
}
