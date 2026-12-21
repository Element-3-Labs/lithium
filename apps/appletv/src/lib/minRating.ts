import { parseMinRating } from '@lithium/core/src/discover/rows'
import { storage } from './storage'
import { createStore } from './store'

const KEY = 'discoverMinRating'

/** This TV's minimum rating for Discover's movies and shows (web lib/discover/minRating.ts); none shows every title. */
export const minRating = createStore<number | undefined>(undefined)

export async function loadMinRating() {
  minRating.set(parseMinRating(await storage.get(KEY).catch(() => null)))
}

export function setMinRating(value: number | undefined) {
  minRating.set(value)
  void (value === undefined ? storage.remove(KEY) : storage.set(KEY, String(value))).catch(() => {})
}
