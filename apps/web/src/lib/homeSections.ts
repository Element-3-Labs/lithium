import { createStore } from './store'

/** The kinds a Home row can keep or leave out (videos always stay). */
export const HOME_KINDS = ['movie', 'show', 'music'] as const
export type HomeKind = (typeof HOME_KINDS)[number]
/** The rows with kind toggles, and the setting holding each one's kinds. */
export type KindsKey = 'comingKinds' | 'topKinds' | 'recentKinds'

/** Which Home rows this device shows, how many titles each row holds, and the kinds some rows keep. */
export type HomeSections = { available: boolean; top: boolean; recent: boolean; next: boolean; coming: boolean; rediscover: boolean; hiddenLibraries: string[]; perRow: number } & Record<KindsKey, HomeKind[]>

/** The choices offered for titles per row. */
export const PER_ROW = [10, 20, 30, 50] as const

const KEY = 'lithium-home'
const DEFAULTS: HomeSections = { available: true, top: true, recent: true, next: true, coming: true, rediscover: true, hiddenLibraries: [], perRow: 20, comingKinds: ['movie', 'show'], topKinds: [...HOME_KINDS], recentKinds: [...HOME_KINDS] }

/** Saved choices over the defaults; anything unreadable falls back to them. */
export function parseSections(raw: string | null): HomeSections {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<HomeSections>) : {}
    // At least one kind: with none, the row would be empty.
    const kinds = (key: KindsKey) => {
      const list = saved[key]
      return Array.isArray(list) && HOME_KINDS.some((k) => list.includes(k)) ? HOME_KINDS.filter((k) => list.includes(k)) : DEFAULTS[key]
    }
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
      comingKinds: kinds('comingKinds'),
      topKinds: kinds('topKinds'),
      recentKinds: kinds('recentKinds'),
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
