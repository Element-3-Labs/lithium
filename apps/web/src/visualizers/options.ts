import { createStore } from '@/lib/store'
import type { Option } from './sdk'

const kept = new Map<string, ReturnType<typeof read>>()
function read({ key, on }: Pick<Option, 'key' | 'on'>) {
  let was: string | null = null
  try {
    was = localStorage.getItem(key)
  } catch {
    // Storage off: as if never used.
  }
  const store = createStore(was ? was === 'on' : on)
  const set = (next: boolean) => {
    store.set(next)
    try {
      localStorage.setItem(key, next ? 'on' : 'off')
    } catch {
      // Storage off: the choice lasts until the page reloads.
    }
  }
  return { get: store.get, use: store.use, set }
}

/** A visualizer's switch, kept on this device. */
export function optionOf(option: Pick<Option, 'key' | 'on'>) {
  if (!kept.has(option.key)) kept.set(option.key, read(option))
  return kept.get(option.key)!
}
