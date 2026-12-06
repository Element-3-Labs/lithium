import { createStore } from './store'

/** The kinds a Home row can keep or leave out (videos always stay). */
export const HOME_KINDS = ['movie', 'show', 'music'] as const
export type HomeKind = (typeof HOME_KINDS)[number]
/** The rows with kind toggles, and the setting holding each one's kinds. */
export type KindsKey = 'comingKinds' | 'topKinds' | 'recentKinds'
/** The kinds each row offers (music has its own Top listened row). */
export const ROW_KINDS: Record<KindsKey, readonly HomeKind[]> = { comingKinds: HOME_KINDS, topKinds: ['movie', 'show'], recentKinds: HOME_KINDS }

/** Which Home rows this device shows, how many titles each row holds, and the kinds some rows keep. */
export type HomeSections = { available: boolean; top: boolean; listened: boolean; recent: boolean; next: boolean; coming: boolean; rediscover: boolean; perRow: number } & Record<KindsKey, HomeKind[]>

/** The choices offered for titles per row. */
export const PER_ROW = [10, 20, 30, 50] as const

const KEY = 'lithium-home'
const DEFAULTS: HomeSections = { available: true, top: true, listened: true, recent: true, next: true, coming: true, rediscover: true, perRow: 20, comingKinds: ['movie', 'show'], topKinds: ['movie', 'show'], recentKinds: [...HOME_KINDS] }

/** Saved choices over the defaults; anything unreadable falls back to them. */
export function parseSections(raw: string | null): HomeSections {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<HomeSections>) : {}
    // At least one kind: with none, the row would be empty.
    const kinds = (key: KindsKey) => {
      const list = saved[key]
      const offered = ROW_KINDS[key]
      return Array.isArray(list) && offered.some((k) => list.includes(k)) ? offered.filter((k) => list.includes(k)) : DEFAULTS[key]
    }
    const flag = (key: 'available' | 'top' | 'listened' | 'recent' | 'next' | 'coming' | 'rediscover') => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULTS[key])
    return {
      available: flag('available'),
      top: flag('top'),
      listened: flag('listened'),
      recent: flag('recent'),
      next: flag('next'),
      coming: flag('coming'),
      rediscover: flag('rediscover'),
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
