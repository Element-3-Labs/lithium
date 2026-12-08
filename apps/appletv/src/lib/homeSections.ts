import { type HomeSections, parseSections } from '@lithium/core'
import { useSyncExternalStore } from 'react'
import { storage } from './storage'

/** Which Home rows this device shows (web lib/homeSections.ts): the shared rules, kept in the device's store. */
const KEY = 'home'
let current = parseSections(null)
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Reads the device's choices (once, at launch). */
export async function loadHomeSections() {
  current = parseSections(await storage.get(KEY).catch(() => null))
  emit()
}

/** Changes and remembers this device's Home rows. */
export function setHomeSections(change: Partial<HomeSections>) {
  current = { ...current, ...change }
  emit()
  // Storage failing: the choice lasts until the app restarts.
  void storage.set(KEY, JSON.stringify(current)).catch(() => {})
}

export function useHomeSections(): HomeSections {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
}
