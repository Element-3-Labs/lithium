import { createStore } from './store'

/** What "Coming this week" can show. */
export const COMING_KINDS = ['movie', 'show', 'album'] as const
export type ComingKind = (typeof COMING_KINDS)[number]

/** Which Home rows this device shows, how many titles each row holds, and the kinds "Coming this week" keeps. */
export type HomeSections = { available: boolean; top: boolean; recent: boolean; next: boolean; coming: boolean; rediscover: boolean; hiddenLibraries: string[]; perRow: number; comingKinds: ComingKind[] }

/** The choices offered for titles per row. */
export const PER_ROW = [10, 20, 30, 50] as const

const KEY = 'lithium-home'
const DEFAULTS: HomeSections = { available: true, top: true, recent: true, next: true, coming: true, rediscover: true, hiddenLibraries: [], perRow: 20, comingKinds: ['movie', 'show'] }

/** Saved choices over the defaults; anything unreadable falls back to them. */
export function parseSections(raw: string | null): HomeSections {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<HomeSections>) : {}
    const flag = (key: 'available' | 'top' | 'recent' | 'next' | 'coming' | 'rediscover') => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULTS[key])
    return {
      available: flag('available'),
      top: flag('top'),
      recent: flag('recent'),
      next: flag('next'),
      coming: flag('coming'),
      rediscover: flag('rediscover'),
      hiddenLibraries: Array.isArray(saved.hiddenLibraries) ? saved.hiddenLibraries.filter((r) => typeof r === 'string') : [],
      perRow: (PER_ROW as readonly number[]).includes(saved.perRow as number) ? (saved.perRow as number) : DEFAULTS.perRow,
      // At least one kind: with none, the row would be empty.
      comingKinds: Array.isArray(saved.comingKinds) && COMING_KINDS.some((k) => saved.comingKinds!.includes(k)) ? COMING_KINDS.filter((k) => saved.comingKinds!.includes(k)) : DEFAULTS.comingKinds,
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
