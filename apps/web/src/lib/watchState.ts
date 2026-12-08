import type { Schemas } from '@lithium/api-client'
import { createStore } from './store'

type Item = Schemas['Item']
type WatchState = Pick<Item, 'watched' | 'position' | 'unwatched_count'>

/**
 * Watched marks changed here since the lists on screen were loaded (`server:id`), so tiles show a
 * Mark watched / unwatched at once instead of after the next load.
 */
export const watchStates = createStore<Record<string, WatchState>>({})

/** Records an item's state as the server answered it. */
export function noteWatchState(server: string, item: Item) {
  watchStates.set((all) => ({ ...all, [`${server}:${item.id}`]: { watched: item.watched, position: item.position, unwatched_count: item.unwatched_count } }))
}

/** The item with its latest watched mark and resume position. */
export function useWatchState(item: Item, server: string): Item {
  const changed = watchStates.use()[`${server}:${item.id}`]
  return changed ? { ...item, ...changed } : item
}
