import { createStore } from './store'

/** Which Home rows this device shows. */
export type HomeSections = { top: boolean; recent: boolean; next: boolean; rediscover: boolean; hiddenLibraries: string[] }

const KEY = 'lithium-home'
const DEFAULTS: HomeSections = { top: true, recent: true, next: true, rediscover: true, hiddenLibraries: [] }

/** Saved choices over the defaults; anything unreadable falls back to them. */
export function parseSections(raw: string | null): HomeSections {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<HomeSections>) : {}
    const flag = (key: 'top' | 'recent' | 'next' | 'rediscover') => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULTS[key])
    return {
      top: flag('top'),
      recent: flag('recent'),
      next: flag('next'),
      rediscover: flag('rediscover'),
      hiddenLibraries: Array.isArray(saved.hiddenLibraries) ? saved.hiddenLibraries.filter((r) => typeof r === 'string') : [],
    }
  } catch {
    return DEFAULTS
  }
}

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
