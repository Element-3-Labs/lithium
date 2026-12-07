import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { type AppCommand, parseRef, type Playing } from './agentControl'
import { livePosition } from './cast'
import { currentNow } from './mediaSession'
import { type Entry, toEntries } from './queue'
import { activeKey, api, useServers } from './servers'
import { createStore } from './store'
import { useEvents } from './events'

/**
 * The Remote panel's side: this person's other open apps on the active server (`/api/v1/apps`),
 * kept live by `app.report`, and the commands that drive their playback and queue.
 */

export type OpenApp = Schemas['OpenApp']

/** The panel listing them: open or not. */
export const remotePanel = createStore<{ open: boolean }>({ open: false })
export const openRemote = () => remotePanel.set({ open: true })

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
  // Follows sign-ins: the server to ask changes once the accounts are known.
  useServers()
  const server = activeKey()
  const load = () => {
    if (!server) return otherApps.set([])
    void unwrap(api(server).GET('/api/v1/apps'))
      .then((all) => otherApps.set(all.filter((a) => a.mine && !a.this_app)))
      .catch(() => otherApps.set([]))
  }
  useEffect(load, [server])
  const apps = otherApps.use()
  useEffect(() => {
    const held = controlling.get()
    if (held && apps && !apps.some((a) => a.id === held.id)) {
      releaseControl()
      toast(`${held.device} closed`)
    }
  }, [apps])
  useEvents((event) => {
    if (event.type !== 'app.report' || event.server !== server) return
    const next = merge(otherApps.get() ?? [], event.data as { id: number; report: unknown })
    if (next.unknown) load()
    else otherApps.set(next.apps)
  })
}

/** Says an answer that isn't ok (the other app couldn't do it, or didn't answer). */
export const tell = (result: Promise<{ ok: boolean; message: string }>) =>
  void result.then((r) => !r.ok && toast.error(r.message || 'It didn’t work')).catch((e: Error) => toast.error(e.message))

/** Sends a command to app `id` on the active server: what the app answered. */
export async function command(id: number, body: AppCommand): Promise<{ ok: boolean; message: string }> {
  const server = activeKey()
  if (!server) return { ok: false, message: 'Not signed in' }
  const result = await unwrap(api(server).POST('/api/v1/apps/{id}/command', { params: { path: { id } }, body }))
  // Its answer says what it shows now: the panel follows at once, before the next report.
  if (result.report) otherApps.set((apps) => apps && merge(apps, { id, report: result.report }).apps)
  return { ok: result.ok, message: result.message ?? '' }
}

/** The app this one controls: its player bar and queue show and drive that app's. */
export const controlling = createStore<{ id: number; device: string } | null>(null)

/** The controlled app, as last reported (null when none, or it's gone). */
export function useControlled(): OpenApp | null {
  const held = controlling.use()
  const apps = otherApps.use()
  return (held && apps?.find((a) => a.id === held.id)) ?? null
}

/** This app's bar and queue drive `app` from now on; what plays here pauses. */
export function takeControl(app: OpenApp) {
  const now = currentNow()
  if (now && !now.paused) now.toggle()
  controlling.set({ id: app.id, device: app.device })
  remotePanel.set({ open: false })
}

/** Back to this app's own player. */
export function releaseControl() {
  controlling.set(null)
}

/** The controlled app's queue as entries (looked up on the active server), with its current index. */
export function useRemoteQueue(app: OpenApp | null): { items: Entry[]; index: number } | null {
  const playing = app && playingOf(app)
  const refs = playing?.queue ?? []
  const key = refs.join(' ')
  const [found, setFound] = useState<{ key: string; items: Entry[] } | null>(null)
  useEffect(() => {
    const server = activeKey()
    if (!server || !refs.length) return setFound({ key, items: [] })
    let live = true
    const ids = [...new Set(refs.map((r) => parseRef(r)?.id ?? -1).filter((id) => id >= 0))]
    void unwrap(api(server).POST('/api/v1/items/playable', { body: { ids } }))
      .then((items) => {
        if (!live) return
        const byId = new Map(toEntries(server, items).map((e) => [e.item.id, e]))
        // Keys from the reference and its occurrence: stable while the queue is reordered.
        const seen = new Map<string, number>()
        const entries = refs.flatMap((ref) => {
          const entry = byId.get(parseRef(ref)?.id ?? -1)
          const n = (seen.get(ref) ?? 0) + 1
          seen.set(ref, n)
          return entry ? [{ ...entry, key: `${ref}#${n}` }] : []
        })
        setFound({ key, items: entries })
      })
      .catch(() => live && setFound({ key, items: [] }))
    return () => {
      live = false
    }
  }, [key])
  if (!playing || found?.key !== key) return null
  return { items: found.items, index: playing.index ?? 0 }
}
