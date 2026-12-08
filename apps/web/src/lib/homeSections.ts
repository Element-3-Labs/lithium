import { type HomeSections, parseSections } from '@lithium/core'
import { createStore } from './store'

export { HOME_KINDS, type HomeKind, type HomeSections, type KindsKey, PER_ROW, parseSections, ROW_KINDS } from '@lithium/core'

const KEY = 'lithium-home'

function read(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export const homeSections = createStore(parseSections(read()))

/** Changes and remembers this device's Home rows. */
export function setHomeSections(change: Partial<HomeSections>) {
  homeSections.set((current) => ({ ...current, ...change }))
  try {
    localStorage.setItem(KEY, JSON.stringify(homeSections.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}
