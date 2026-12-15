import type { ApiClient, Schemas } from '@lithium/api-client'
import { parseRatingSource, parseSections, unwrap } from '@lithium/core'
import { assistantButton, setAssistantButton } from './assistantButton'
import { crossfade, loadCrossfade, parseCrossfade, setCrossfade } from './crossfade'
import { homeSections, loadHomeSections, setHomeSections, subscribeHomeSections } from './homeSections'
import { loadRatings, ratingSource, scoreIcons, setRatingSource, setScoreIcons } from './ratings'
import { storage } from './storage'

/**
 * This TV's own settings as the person's (web lib/userSync.ts, for settings only): kept on each of
 * their servers as `setting:<name>` entries (`/me/sync`), newest wins. History, Favorites, Later and
 * playlists stay each server's here: the person's other apps copy those between servers.
 * shortcut: subtitle size (`setting:subtitle_size`) is left out: the player keeps it on its own.
 */

type Entry = Schemas['SyncEntry']
type Local = { get: () => unknown; set: (value: unknown) => void; subscribe: (listener: () => void) => () => void }

const LOCAL: Record<string, Local> = {
  assistant_button: { get: assistantButton.get, set: (v) => typeof v === 'boolean' && setAssistantButton(v), subscribe: assistantButton.subscribe },
  home: { get: homeSections, set: (v) => setHomeSections(parseSections(JSON.stringify(v))), subscribe: subscribeHomeSections },
  crossfade: { get: crossfade.get, set: (v) => setCrossfade(parseCrossfade(v)), subscribe: crossfade.subscribe },
  ratings: {
    get: () => ({ icons: scoreIcons.get(), source: ratingSource.get() }),
    set: (v) => {
      const r = (v ?? {}) as { icons?: unknown; source?: unknown }
      setScoreIcons(r.icons !== false)
      setRatingSource(parseRatingSource(typeof r.source === 'string' ? r.source : null))
    },
    subscribe: (listener) => {
      const off = [scoreIcons.subscribe(listener), ratingSource.subscribe(listener)]
      return () => off.forEach((f) => f())
    },
  },
}
const KEYS = Object.keys(LOCAL).map((name) => `setting:${name}`)

/**
 * What this TV remembers: per account (`<server>#<user>`), the `seq` read up to and the newest stamp
 * seen of each setting; per person (a profile's uid, `''` for the account holder), when each of
 * this TV's settings changed.
 */
export type SyncState = { cursors: Record<string, number>; seen: Record<string, Record<string, number>>; stamps: Record<string, Record<string, number>> }

/**
 * One round's decisions, from the entries each account changed since its cursor: the newest of each
 * setting to take here (newer than this TV's), what each account has seen after it, this TV's stamps
 * after it, and which settings each account lacks (this TV's newer).
 */
export function plan(reads: Record<string, Entry[]>, seen: SyncState['seen'], stamps: Record<string, number>) {
  const nextSeen: SyncState['seen'] = {}
  const newest = new Map<string, Entry>()
  for (const [account, entries] of Object.entries(reads)) {
    const had = (nextSeen[account] = { ...seen[account] })
    for (const e of entries) {
      if (!KEYS.includes(e.key) || e.deleted) continue
      had[e.key] = Math.max(had[e.key] ?? -1, e.changed_at)
      if (e.changed_at > (newest.get(e.key)?.changed_at ?? -1)) newest.set(e.key, e)
    }
  }
  const apply = [...newest.values()].filter((e) => e.changed_at > (stamps[e.key] ?? -1))
  const after = { ...stamps, ...Object.fromEntries(apply.map((e) => [e.key, e.changed_at])) }
  const send = Object.fromEntries(Object.keys(reads).map((account) => [account, Object.keys(after).filter((key) => after[key]! > (nextSeen[account]![key] ?? -1))]))
  return { apply, seen: nextSeen, stamps: after, send }
}

const STORE = 'settingSync'
let state: SyncState = { cursors: {}, seen: {}, stamps: {} }
let applying = false
/** False until this TV's settings are read: a round waits for them. */
let ready = false
let person = ''
let timer: ReturnType<typeof setTimeout> | undefined
let accounts: { id: string; api: ApiClient }[] = []

const save = () => void storage.set(STORE, JSON.stringify(state)).catch(() => {})

/** Reads this TV's settings, then follows their changes (a change is stamped and passed on soon). */
export async function loadLocalSettings() {
  await Promise.all([loadHomeSections(), loadRatings(), loadCrossfade()])
  try {
    const saved = JSON.parse((await storage.get(STORE).catch(() => null)) ?? '{}') as Partial<SyncState>
    state = { cursors: saved.cursors ?? {}, seen: saved.seen ?? {}, stamps: saved.stamps ?? {} }
  } catch {
    // Unreadable: the next round reads every server again.
  }
  for (const [name, local] of Object.entries(LOCAL))
    local.subscribe(() => {
      if (applying) return
      const stamps = (state.stamps[person] ??= {})
      const key = `setting:${name}`
      stamps[key] = Math.max(Date.now(), (stamps[key] ?? 0) + 1)
      save()
      later()
    })
  ready = true
}

/** Every entry of an account after `after`, and the `seq` to read after next. */
async function readAll(api: ApiClient, after: number): Promise<{ entries: Entry[]; seq: number }> {
  const entries: Entry[] = []
  for (;;) {
    const page = await unwrap(api.GET('/api/v1/me/sync', { params: { query: { after } } }))
    entries.push(...page.entries)
    after = page.seq
    if (!page.more) return { entries, seq: after }
  }
}

let running: Promise<void> | null = null
/** One round: read what each account changed, take the newer settings, give each account what it lacks. */
export function syncSettings(): Promise<void> {
  if (!ready) return Promise.resolve(later())
  running ??= (async () => {
    try {
      const reads: Record<string, Entry[]> = {}
      const tops: Record<string, number> = {}
      for (const a of accounts) {
        try {
          const { entries, seq } = await readAll(a.api, state.cursors[a.id] ?? 0)
          reads[a.id] = entries
          tops[a.id] = seq
        } catch {
          // Not answering: no part of this round.
        }
      }
      const result = plan(reads, state.seen, state.stamps[person] ?? {})
      applying = true
      try {
        for (const e of result.apply) LOCAL[e.key.replace(/^setting:/, '')]?.set(e.value)
      } finally {
        applying = false
      }
      state.stamps[person] = result.stamps
      state.seen = { ...state.seen, ...result.seen }
      for (const a of accounts) {
        if (!(a.id in reads)) continue
        state.cursors[a.id] = tops[a.id] ?? 0
        const keys = result.send[a.id] ?? []
        if (!keys.length) continue
        const entries = keys.map((key) => ({ key, value: LOCAL[key.replace(/^setting:/, '')]!.get(), changed_at: result.stamps[key]!, deleted: false, seq: 0 }))
        const sent = await unwrap(a.api.PUT('/api/v1/me/sync', { body: { entries } })).then(
          () => true,
          () => false,
        )
        if (sent) for (const e of entries) state.seen[a.id]![e.key] = e.changed_at
      }
      save()
    } finally {
      running = null
    }
  })()
  return running
}

/** A round a few seconds from now (changes come in bursts). */
export function later(ms = 3000) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncSettings(), ms)
}

/** The accounts in use and who this TV is now: a round runs when they change. */
export function setSyncAccounts(next: { id: string; api: ApiClient }[], who: string) {
  const changed = next.map((a) => a.id).join(' ') !== accounts.map((a) => a.id).join(' ') || who !== person
  accounts = next
  person = who
  if (changed && next.length) later(500)
}
