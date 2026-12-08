import { useSyncExternalStore } from 'react'

/** A value screens share and follow (web lib/store.ts). */
export function createStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  return {
    get: () => value,
    subscribe,
    set(next: T | ((now: T) => T)) {
      value = typeof next === 'function' ? (next as (now: T) => T)(value) : next
      listeners.forEach((l) => l())
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  }
}
