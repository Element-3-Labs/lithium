import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { type AppCommand, parseRef, type Playing, playHere } from './agentControl'
import { castTo, livePosition } from './cast'
import { currentNow, type NowPlaying } from './mediaSession'
import { current, queue, type Queue } from './queue'
import { activeKey, api } from './servers'
import { createStore } from './store'
import { useEvents } from './events'

/**
 * The Remote panel's side: this person's other open apps on the active server (`/api/v1/apps`),
 * kept live by `app.report`, and the commands that drive them or move playback between them.
 */

export type OpenApp = Schemas['OpenApp']

/** The panel: open or not, and on "Send to…" (choosing where this app's playback goes). */
export const remotePanel = createStore<{ open: boolean; sending?: boolean }>({ open: false })
export const openRemote = (sending = false) => remotePanel.set({ open: true, sending })

/** The playing part of an app's report, if it has one. */
export const playingOf = (app: OpenApp): Playing | null => ((app.report as { playing?: Playing | null } | null)?.playing ?? null)

/** An app of an older version: it says what plays in words only, so it can't be controlled. */
export const tooOld = (app: OpenApp) => !playingOf(app) && !!(app.report as { now_playing?: string | null } | null)?.now_playing

/** Where it plays now, from the report's reading (`at`, epoch ms). */
export const positionNow = (playing: Playing, now = Date.now()) => livePosition(playing, playing.at, now)

/**
 * The apps after an `app.report`: its report replaced, or the app gone (`null`). `unknown` is an
 * app not listed yet (its device's name comes from the list): fetch the list again.
 */
export function merge(apps: OpenApp[], event: { id: number; report: unknown }): { apps: OpenApp[]; unknown: boolean } {
  if (event.report == null) return { apps: apps.filter((a) => a.id !== event.id), unknown: false }
  if (!apps.some((a) => a.id === event.id)) return { apps, unknown: true }
  return { apps: apps.map((a) => (a.id === event.id ? { ...a, report: event.report as OpenApp['report'] } : a)), unknown: false }
}

/** This person's other apps on the active server, live; `null` until first loaded. */
export const otherApps = createStore<OpenApp[] | null>(null)

/** Keeps `otherApps` current (mounted once, with the panel). */
export function useFollowOtherApps() {
  const server = activeKey()
  const load = () => {
    if (!server) return otherApps.set([])
    void unwrap(api(server).GET('/api/v1/apps'))
      .then((all) => otherApps.set(all.filter((a) => a.mine && !a.this_app)))
      .catch(() => otherApps.set([]))
  }
  useEffect(load, [server])
  useEvents((event) => {
    if (event.type !== 'app.report' || event.server !== server) return
    const next = merge(otherApps.get() ?? [], event.data as { id: number; report: unknown })
    if (next.unknown) load()
    else otherApps.set(next.apps)
  })
}

/** Sends a command to app `id` on the active server: what the app answered. */
export async function command(id: number, body: AppCommand): Promise<{ ok: boolean; message: string }> {
  const server = activeKey()
  if (!server) return { ok: false, message: 'Not signed in' }
  const result = await unwrap(api(server).POST('/api/v1/apps/{id}/command', { params: { path: { id } }, body }))
  // Its answer says what it shows now: the panel follows at once, before the next report.
  if (result.report) otherApps.set((apps) => apps && merge(apps, { id, report: result.report }).apps)
  return { ok: result.ok, message: result.message ?? '' }
}

/** What "Send here" and "Send to…" use, passed in so the order can be checked without real apps. */
export type Movers = {
  command: typeof command
  playHere: typeof playHere
  openTitle: (ref: string) => void
  castTo: (server: string, appId: number, deviceName: string, item: { id: number; kind: string; title: string; poster_url?: string | null }, start: number) => Promise<void>
  pauseHere: () => void
  now: () => number
  /** What plays here, and the music queue. */
  here: () => NowPlaying | null
  music: () => Queue | null
  server: () => string | null
}

export const movers = (openTitle: (ref: string) => void): Movers => ({
  command,
  playHere,
  openTitle,
  castTo: (server, id, name, item, start) => castTo(server, { id, name, kind: 'desktop', this_device: false, playing: null }, item, { start }),
  pauseHere: () => {
    const now = currentNow()
    if (now && !now.paused) now.toggle()
  },
  now: Date.now,
  here: currentNow,
  music: queue.get,
  server: activeKey,
})

/**
 * "Send here": what `app` plays starts on this app, then pauses there. Music moves its queue; a
 * video opens here and resumes (the pause saved where it was). Nothing pauses when starting fails.
 */
export async function sendHere(app: OpenApp, m: Movers): Promise<{ ok: boolean; message: string }> {
  const playing = playingOf(app)
  if (!playing) return { ok: false, message: 'Nothing is playing there' }
  if (playing.kind === 'music') {
    const songs = playing.queue ?? []
    if (!songs.length) return { ok: false, message: "That song can't move (a preview, or another server's)" }
    const started = await m.playHere(songs, playing.index ?? 0, positionNow(playing, m.now()))
    if (!started.ok) return started
    await m.command(app.id, { type: 'player', command: 'pause' })
    return started
  }
  if (!parseRef(playing.ref)) return { ok: false, message: "That video can't move" }
  // Paused first: its progress (where to resume here) is saved with the pause.
  const paused = await m.command(app.id, { type: 'player', command: 'pause' })
  if (!paused.ok) return paused
  m.openTitle(playing.ref)
  return { ok: true, message: `Playing ${playing.title}` }
}

/**
 * "Send to…": what this app plays starts on `app`, then pauses here. Music moves its queue through
 * `play`; a video is cast there (the app must allow casting).
 */
export async function sendTo(app: OpenApp, m: Movers): Promise<{ ok: boolean; message: string }> {
  const here = m.here()
  if (!here) return { ok: false, message: 'Nothing is playing here' }
  const position = here.position
  if (here.kind === 'music') {
    const music = m.music()
    const entry = music && current(music)
    const same = music && entry?.server ? music.items.filter((e) => e.server === entry.server && !e.preview) : []
    const index = entry ? same.indexOf(entry) : -1
    if (index < 0) return { ok: false, message: "This song can't move (a preview, or another server's)" }
    const sent = await m.command(app.id, { type: 'play', items: same.slice(0, 500).map((e) => `s-${e.server}-${e.item.id}`), index: Math.min(index, 499), position })
    if (sent.ok) m.pauseHere()
    return sent
  }
  const ref = here.ref ? parseRef(here.ref) : null
  // Cast through the server both apps are on (the panel lists the active server's apps).
  if (!ref || ref.server !== m.server()) return { ok: false, message: "This video can't move" }
  await m.castTo(ref.server, app.id, app.device, { id: ref.id, kind: 'video', title: here.title, poster_url: here.poster }, position)
  m.pauseHere()
  return { ok: true, message: `Playing on ${app.device}` }
}
