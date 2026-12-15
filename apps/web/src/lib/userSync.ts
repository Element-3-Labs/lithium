import type { Schemas } from '@lithium/api-client'
import { assistantButton, setAssistantButton } from './assistant'
import { timeAgo, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { crossfade, parseCrossfade, setCrossfade } from './crossfade'
import { useEvents } from './events'
import { homeSections, parseSections, setHomeSections } from './homeSections'
import { person } from './profiles'
import { RATING_SOURCE_KEY, ratingSource, SCORE_ICONS_KEY, scoreIcons, parseRatingSource, setRatingSource, setScoreIcons } from './ratingPrefs'
import { reachable } from './reachability'
import { api, patchServer, inUse, servers } from './servers'
import { session } from './session'
import { createStore } from './store'

// A person's own data (settings, history, Favorites and Later, playlists) is kept on every server
// they use: each server stamps its changes, and this app gives each server what the others have
// newer. Servers never talk to each other for this.

export type Entry = Schemas['SyncEntry']

/**
 * What each account should receive: of the other accounts' entries it hasn't been given yet
 * (`seq` above the cursor `source>target`), the newest per key, unless its own is as new.
 */
export function toSend(reads: Record<string, Entry[]>, cursors: Record<string, number>): Record<string, Entry[]> {
  const out: Record<string, Entry[]> = {}
  for (const [target, own] of Object.entries(reads)) {
    const mine = new Map(own.map((e) => [e.key, e.changed_at]))
    const newest = new Map<string, Entry>()
    for (const [source, entries] of Object.entries(reads)) {
      if (source === target) continue
      const after = cursors[`${source}>${target}`] ?? 0
      for (const e of entries) {
        if ((e.seq ?? 0) <= after || e.changed_at <= (mine.get(e.key) ?? -1)) continue
        const had = newest.get(e.key)
        if (!had || e.changed_at > had.changed_at) newest.set(e.key, e)
      }
    }
    out[target] = [...newest.values()]
  }
  return out
}

// ---------- this device's preferences, now the person's ----------

type Local = { stored: string[]; get: () => unknown; set: (value: unknown) => void; stores: { subscribe: (f: () => void) => () => void }[] }
const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
const SUBTITLE_SIZE = 'lithium-subtitle-size'
/** Settings this device keeps (and reads offline), synced as the person's: `setting:<name>`. */
const LOCAL: Record<string, Local> = {
  home: { stored: ['lithium-home'], get: () => homeSections.get(), set: (v) => setHomeSections(parseSections(JSON.stringify(v))), stores: [homeSections] },
  crossfade: { stored: ['lithium-crossfade'], get: () => crossfade.get(), set: (v) => setCrossfade(parseCrossfade(JSON.stringify(v))), stores: [crossfade] },
  ratings: {
    stored: [SCORE_ICONS_KEY, RATING_SOURCE_KEY],
    get: () => ({ icons: scoreIcons.get(), source: ratingSource.get() }),
    set: (v) => {
      const r = (v ?? {}) as { icons?: unknown; source?: unknown }
      setScoreIcons(r.icons !== false)
      setRatingSource(parseRatingSource(typeof r.source === 'string' ? r.source : null))
    },
    stores: [scoreIcons, ratingSource],
  },
  assistant_button: { stored: ['lithium-assistant-button'], get: () => assistantButton.get(), set: (v) => typeof v === 'boolean' && setAssistantButton(v), stores: [assistantButton] },
  subtitle_size: {
    stored: [SUBTITLE_SIZE],
    get: () => read(SUBTITLE_SIZE),
    set: (v) => {
      if (typeof v !== 'string') return
      try {
        localStorage.setItem(SUBTITLE_SIZE, JSON.stringify(v))
      } catch {
        // Storage off: this device keeps its own.
      }
    },
    stores: [],
  },
}

// ---------- what this device remembers ----------

/**
 * `cursors`: per pair of accounts (`<server>#<user>` or `local:<person>`), the highest `seq` of the
 * source already given to the target. `stamps`: per person, when this device's settings changed.
 * `copied`: per server, when a round last gave it everything.
 */
type Saved = { cursors: Record<string, number>; stamps: Record<string, Record<string, number>>; copied: Record<string, number> }
const STORE = 'lithium-sync'
function load(): Saved {
  const saved = read(STORE) as Partial<Saved> | null
  return { cursors: saved?.cursors ?? {}, stamps: saved?.stamps ?? {}, copied: saved?.copied ?? {} }
}
const saved = load()
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved))
  } catch {
    // Storage off: the next start reads every server again.
  }
}

/** Per server: when this device last gave it everything, and whether the latest round did. */
export type SyncStatus = { copied: Record<string, number>; current: Record<string, boolean> }
export const syncStatus = createStore<SyncStatus>({ copied: { ...saved.copied }, current: {} })

/** What Settings → Servers says of the person's data on server `key`. */
export function dataText(key: string, status: SyncStatus, now = Date.now()): string {
  if (status.current[key]) return 'Your data: up to date'
  const at = status.copied[key]
  return at ? `Your data: last copied ${timeAgo(new Date(at).toISOString(), now)}` : 'Your data: not copied here yet'
}
/** Grows after each round that brought something: views showing synced data reload. */
export const synced = createStore(0)

// The person this device's settings belong to: a profile by its uid; the account holder (or anyone
// without profiles) is `''`, whoever uses the device.
const LOCAL_ID = () => `local:${person()}`

/** This device's settings as entries (`seq` is their stamp). Settings made before syncing count as oldest, outside a profile. */
function localEntries(): Entry[] {
  const stamps = saved.stamps[person()] ?? {}
  return Object.entries(LOCAL).flatMap(([name, local]) => {
    const key = `setting:${name}`
    const setHere = local.stored.some((k) => {
      try {
        return localStorage.getItem(k) !== null
      } catch {
        return false
      }
    })
    const stamp = stamps[key] ?? (person() === '' && setHere ? 0 : undefined)
    if (stamp === undefined) return []
    return [{ key, value: local.get(), changed_at: stamp, deleted: false, seq: stamp + 1 }]
  })
}

let applying = false
/** Takes the newer settings into this device's. */
function applyLocal(entries: Entry[]) {
  const stamps = (saved.stamps[person()] ??= {})
  applying = true
  try {
    for (const e of entries) {
      const local = LOCAL[e.key.replace(/^setting:/, '')]
      if (!local || e.deleted || !e.key.startsWith('setting:') || e.changed_at <= (stamps[e.key] ?? -1)) continue
      local.set(e.value)
      stamps[e.key] = e.changed_at
    }
  } finally {
    applying = false
  }
}

/** One of this device's settings changed: stamp it and pass it on soon. */
export function localChanged(name: string) {
  const stamps = (saved.stamps[person()] ??= {})
  const key = `setting:${name}`
  stamps[key] = Math.max(Date.now(), (stamps[key] ?? 0) + 1)
  save()
  later()
}
for (const [name, local] of Object.entries(LOCAL)) for (const store of local.stores) store.subscribe(() => applying || localChanged(name))

// ---------- a round ----------

const PAGE = 1000

/** Every entry of server `key` after `after`, and the `seq` to ask after next. */
async function readAll(key: string, after: number): Promise<{ entries: Entry[]; seq: number }> {
  const entries: Entry[] = []
  for (;;) {
    const page = await unwrap(api(key).GET('/api/v1/me/sync', { params: { query: { after } } }), false)
    entries.push(...page.entries)
    after = page.seq
    if (!page.more) return { entries, seq: after }
  }
}

/** Gives server `key` entries; whether it kept any. */
async function push(key: string, entries: Entry[]): Promise<boolean> {
  let kept = 0
  for (let i = 0; i < entries.length; i += PAGE) {
    kept += (await unwrap(api(key).PUT('/api/v1/me/sync', { body: { entries: entries.slice(i, i + PAGE) } }), false)).kept
  }
  return kept > 0
}

/** One pass: read what each reachable server changed, give each the others' newer entries. */
async function round() {
  if (held) return
  const accounts = servers.get().flatMap((s) => (inUse(s) && reachable.get()[s.key] !== false ? [{ key: s.key, id: `${s.key}#${s.user.id}` }] : []))
  if (!accounts.length) return
  const local = LOCAL_ID()
  const ids = [...accounts.map((a) => a.id), local]
  const reads: Record<string, Entry[]> = {}
  const tops: Record<string, number> = {}
  const current: Record<string, boolean> = {}
  for (const a of accounts) {
    // From the oldest cursor any other account has for it: a server away for long gets it all.
    const after = Math.min(...ids.filter((t) => t !== a.id).map((t) => saved.cursors[`${a.id}>${t}`] ?? 0))
    try {
      const { entries, seq } = await readAll(a.key, after)
      reads[a.id] = entries
      tops[a.id] = seq
    } catch {
      // Unread, it's no target this round either.
    }
  }
  reads[local] = localEntries()
  tops[local] = Math.max(0, ...reads[local].map((e) => e.seq ?? 0))
  const sends = toSend(reads, saved.cursors)
  const changed = new Set<string>()
  for (const target of Object.keys(reads)) {
    const account = accounts.find((a) => a.id === target)
    try {
      if (account) {
        if (await push(account.key, sends[target] ?? [])) changed.add(account.key)
      } else applyLocal(sends[target] ?? [])
    } catch {
      continue
    }
    for (const source of Object.keys(reads)) if (source !== target) saved.cursors[`${source}>${target}`] = tops[source] ?? 0
    if (account) {
      saved.copied[account.key] = Date.now()
      current[account.key] = true
    }
  }
  save()
  syncStatus.set({ copied: { ...saved.copied }, current })
  // A server's own changes (another app) count too: what shows them reloads.
  for (const a of accounts) if (reads[a.id]?.some((e) => e.key.startsWith('setting:'))) changed.add(a.key)
  for (const key of changed) {
    const { data } = await api(key)
      .GET('/api/v1/me')
      .catch(() => ({ data: undefined }))
    if (data) patchServer(key, { user: data })
  }
  if (changed.size || Object.values(reads).some((r) => r.length)) synced.set((n) => n + 1)
}

let running: Promise<void> | null = null
let again = false
let held = false

/**
 * Runs `fn` (a switch to another person) with no round in flight: a round reads as one person and
 * writes with the sessions it finds, so one spanning a switch would copy one person's data to another.
 */
export async function hold<T>(fn: () => Promise<T>): Promise<T> {
  held = true
  clearTimeout(timer)
  try {
    await running
    return await fn()
  } finally {
    held = false
    later()
  }
}
/** Runs a round now (or right after the one running). */
export function syncAll(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await round().catch(() => {})
      } while (again)
    } finally {
      running = null
    }
  })()
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
/** A round a few seconds from now (changes come in bursts: progress, sliders). */
export function later(ms = 5000) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncAll(), ms)
}

/** Keeps every server up to date while the app runs: at start, on signing in, when a server comes back, on `me.synced`. */
export function UserSync() {
  const loaded = session.loaded.use()
  useEffect(() => {
    if (!loaded) return
    void syncAll()
    let signedIn = new Set(servers.get().filter(inUse).map((s) => `${s.key}#${s.user.id}`))
    const offServers = servers.subscribe(() => {
      const now = new Set(servers.get().filter(inUse).map((s) => `${s.key}#${s.user.id}`))
      if ([...now].some((id) => !signedIn.has(id))) void syncAll()
      signedIn = now
    })
    let up = { ...reachable.get() }
    const offReachable = reachable.subscribe(() => {
      const now = reachable.get()
      if (Object.entries(now).some(([key, ok]) => ok && up[key] === false)) void syncAll()
      up = { ...now }
    })
    return () => {
      offServers()
      offReachable()
    }
  }, [loaded])
  useEvents((event) => {
    if (event.type === 'me.synced') later()
  })
  return null
}
