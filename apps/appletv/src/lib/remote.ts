import type { ApiClient } from '@lithium/api-client'
import {
  type AppCommand,
  type ControlResult,
  currentEntry,
  type Entry,
  type From,
  freshQueue,
  type Levers,
  mayRun,
  mergeReport,
  type OpenApp,
  playingReport,
  remoteNotice,
  runCommand,
  toEntries,
  unwrap,
} from '@lithium/core'
import { parseRef } from '@lithium/core/src/commands/playback'
import { type Href, router, usePathname } from 'expo-router'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { playing as musicBar } from '@/components/music/MusicPlayer'
import { agentControl } from './agentControl'
import { editQueue, idsOn, sortByRefs, type Now, outOf, playerControl, playingKey, reportDue } from './control'
import { reportApp, sendEvent, useServerEvents } from './events'
import { addToQueue, clearUpcoming, jump, move, notice, playNext, queue, remove, setRepeat, shuffleQueue, startAt, unshuffleQueue } from './queue'
import { createStore } from './store'
import { actOnWords } from './voice'

/**
 * "Your other apps" on the Apple TV, both ways (web lib/remote.ts and lib/agentControl.ts): this TV
 * reports what it plays on the server's event connection and obeys the commands the person's other
 * apps and agents send it; the Your other apps page lists those apps and drives what they play.
 */

/** The video player's controls while it plays (set by the play screen). */
export const videoNow = createStore<Now | null>(null)

/** The music, as its bar shows it, while the queue plays. */
function musicNow(): Now | null {
  const state = queue.get()
  const entry = currentEntry(state)
  const bar = musicBar.get()
  if (!state || state.closed || !entry || !bar) return null
  return {
    kind: 'music',
    ref: entry.preview ? entry.preview.ref : `s-${entry.server}-${entry.item.id}`,
    title: bar.title,
    subtitle: bar.subtitle ?? null,
    poster: bar.poster ?? null,
    paused: bar.paused,
    position: bar.position,
    duration: bar.duration,
    toggle: bar.onToggle,
    seek: bar.onSeek,
    next: bar.onNext,
    previous: bar.onPrevious,
    stop: bar.onClose,
  }
}

/** What plays on this TV now: the video, else the music. */
export const currentNow = () => videoNow.get() ?? musicNow()

/** What this app shows now (web `appReport`). */
function appReport(page: string) {
  const music = queue.get()
  const entry = currentEntry(music)
  return {
    page,
    title: null,
    now_playing: entry && !music?.closed ? [entry.item.title, entry.artist].filter(Boolean).join(' · ') : null,
    paused: music && !music.closed ? music.paused : null,
    // shortcut: no actions of what's open (the web's palette rows); agents drive this TV with words and controls.
    actions: [],
    platform: 'tv',
    playing: playingReport(currentNow(), music),
    agents: agentControl.get().allow,
  }
}

const subscribeNow = (listener: () => void) => {
  const off = [videoNow.subscribe(listener), musicBar.subscribe(listener), queue.subscribe(listener)]
  return () => off.forEach((f) => f())
}

/** Starts another app's queue here: its songs on the servers this TV uses, from `index`, at `position`. */
async function playHere(on: On, items: string[], index: number, position = 0): Promise<ControlResult> {
  const start = parseRef(items[index] ?? '')
  if (!start || !on.keys.includes(start.server)) return { ok: false, message: "This app isn't signed in to that server" }
  const entries = await findHere(on, items)
  if (!entries.length) return { ok: false, message: 'None of these can play here' }
  const at = Math.max(0, entries.findIndex((e) => e.server === start.server && e.item.id === start.id))
  if (position > 0) startAt(entries[at]!.key, position)
  queue.set((previous) => freshQueue(entries, at, previous))
  return { ok: true, message: `Playing ${entries[at]!.item.title}${outOf(entries.length, items.length)}` }
}

/** The songs of `refs` on the servers this TV uses, in their order; others left out. */
async function findHere(on: On, refs: string[]): Promise<Entry[]> {
  const found = await Promise.all(
    [...idsOn(refs, on.keys)].map(async ([server, ids]) => toEntries(server, await unwrap(on.apiFor(server).POST('/api/v1/items/playable', { body: { ids } })))),
  )
  return sortByRefs(found.flat(), refs)
}

/** The servers this TV uses: their keys, and a server's client. `server` sent the command (its words run there). */
type On = { keys: string[]; apiFor: (key: string) => ApiClient; server: string }

/** What runs commands on this TV: its players, queue and pages. */
function levers(on: On): Levers {
  return {
    navigate: (path) => router.push(path as Href),
    say: (text) => actOnWords(on.apiFor(on.server), on.server, text),
    player: (command) => playerControl(command, currentNow(), queue.get(), jump),
    play: (items, index, position) => playHere(on, items, index, position),
    queue: (command) =>
      editQueue(command, queue.get(), { find: (refs) => findHere(on, refs), playNext, addToQueue, move, remove, clearUpcoming, shuffle: shuffleQueue, unshuffle: unshuffleQueue, setRepeat }),
    actions: () => [],
  }
}

/**
 * Signed in, this TV reports what it shows and plays to every server it uses (at once when that
 * changes, and after a seek) and runs the commands any of them sends it, answering each. Mounted once.
 */
export function useAppControl(keys: string[], apiFor: (key: string) => ApiClient) {
  const signedIn = keys.length > 0
  const page = usePathname()
  const pageRef = useRef(page)
  pageRef.current = page
  const shown = useSyncExternalStore(subscribeNow, () => playingKey(currentNow()))
  const music = queue.use()
  // Your other apps and agents see at once whether agents may control this TV.
  const agents = agentControl.use().allow
  const last = useRef<{ key: string; position: number; at: number; paused: boolean } | null>(null)

  useEffect(() => {
    if (!signedIn) return
    const send = () => {
      const report = appReport(pageRef.current)
      last.current = report.playing ? { key: playingKey(currentNow()), position: report.playing.position, at: report.playing.at, paused: report.playing.paused } : null
      reportApp(report)
    }
    // A burst of changes (a page opening) sends one report.
    const timer = setTimeout(send, 300)
    // A seek here, or a song's position drifting from what was reported.
    const check = setInterval(() => {
      const now = currentNow()
      if (now && reportDue(last.current, playingKey(now), now.position)) send()
    }, 5000)
    return () => {
      clearTimeout(timer)
      clearInterval(check)
    }
  }, [signedIn, page, shown, agents, music?.items, music?.index, music?.repeat, music?.original, music?.paused, music?.closed])

  useServerEvents((event) => {
    if (event.type !== 'app.command' || !keys.includes(event.server)) return
    const { id, command, by, from } = event.data as { id: number; command: AppCommand; by: string; from?: From }
    // Its answer says what's shown after: give a navigation time to land.
    const answer = (result: ControlResult) => setTimeout(() => sendEvent(event.server, { type: 'reply', data: { id, ...result, report: appReport(pageRef.current) } }), 400)
    if (!mayRun(from, agentControl.get().allow)) return void answer({ ok: false, message: 'Agents may not control this app (turned off on it)' })
    void runCommand(command, levers({ keys, apiFor, server: event.server }))
      .catch((e: Error) => ({ ok: false, message: e.message }))
      .then((result) => {
        if (result.ok) notice.set(remoteNotice(by, result.message))
        answer(result)
      })
  }, null)
}

/** This person's other apps, live; `null` until first loaded. */
export const otherApps = createStore<OpenApp[] | null>(null)

/**
 * Keeps `otherApps` current while the page shows them.
 * shortcut: the apps open on server `server` (the primary one); the web lists them from every server.
 */
export function useFollowOtherApps(api: ApiClient, server: string) {
  useEffect(() => {
    const load = () =>
      void unwrap(api.GET('/api/v1/apps'))
        .then((all) => otherApps.set(all.filter((a) => a.mine && !a.this_app)))
        .catch(() => otherApps.set([]))
    load()
  }, [api])
  useServerEvents((event) => {
    if (event.type !== 'app.report') return
    const next = mergeReport(otherApps.get() ?? [], event.data as { id: number; report: unknown })
    if (next.unknown) void unwrap(api.GET('/api/v1/apps')).then((all) => otherApps.set(all.filter((a) => a.mine && !a.this_app)), () => {})
    else otherApps.set(next.apps)
  }, server)
}

/** The app this one controls (web `controlling`). */
export const controlling = createStore<{ id: number; device: string } | null>(null)

/** This TV drives `app` from now on; what plays here pauses (web `takeControl`). */
export function takeControl(app: OpenApp) {
  const now = currentNow()
  if (now && !now.paused) now.toggle()
  controlling.set({ id: app.id, device: app.device })
}

/** Sends a command to app `id`: what it answered. Its answer's report shows at once, before the next one. */
export async function command(api: ApiClient, id: number, body: AppCommand): Promise<ControlResult> {
  const result = await unwrap(api.POST('/api/v1/apps/{id}/command', { params: { path: { id } }, body }))
  if (result.report) otherApps.set((apps) => apps && mergeReport(apps, { id, report: result.report }).apps)
  return { ok: result.ok, message: result.message ?? '' }
}
