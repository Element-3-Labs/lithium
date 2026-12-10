import type { Schemas } from '@lithium/api-client'
import { currentEntry, type Entry, type Queue } from '../queue'
import type { AppCommand, AppPlaying } from './types'

/**
 * Remote control between a person's open apps (`/api/v1/apps`), shared by the web and the Apple TV:
 * what an app reports it plays, and how a command sent to it is run.
 */

export type OpenApp = Schemas['OpenApp']
export type ControlResult = { ok: boolean; message: string }
export type PlayerControl = Extract<AppCommand, { type: 'player' }>
export type QueueEdit = Extract<AppCommand, { type: 'queue' }>
/** An action of what's open, as agents see it. */
export type AppAction = { id: string; label: string; run: () => unknown }

/** The playing part of an app's report, if it has one. */
export const playingOf = (app: OpenApp): AppPlaying | null => (app.report as { playing?: AppPlaying | null } | null)?.playing ?? null

/** An app of an older version: it says what plays in words only, so it can't be controlled. */
export const tooOld = (app: OpenApp) => !playingOf(app) && !!(app.report as { now_playing?: string | null } | null)?.now_playing

/**
 * The apps after an `app.report`: its report replaced, or the app gone (`null`). `unknown` is an
 * app not listed yet (its device's name comes from the list): fetch the list again.
 */
export function mergeReport(apps: OpenApp[], event: { id: number; report: unknown }): { apps: OpenApp[]; unknown: boolean } {
  if (event.report == null) return { apps: apps.filter((a) => a.id !== event.id), unknown: false }
  if (!apps.some((a) => a.id === event.id)) return { apps, unknown: true }
  return { apps: apps.map((a) => (a.id === event.id ? { ...a, report: event.report as OpenApp['report'] } : a)), unknown: false }
}

/** Most queue items a report carries (the server's limit). */
const QUEUE_MAX = 500

/** A song's reference, as reports carry it. */
export const refOf = (e: Entry) => `s-${e.server}-${e.item.id}`

/**
 * The queue's songs another app can take over or edit: the library songs of the current one's
 * server (not previews, nor other servers), at most 500, each with its place in the whole queue.
 * Reports list these, and the queue commands count in them.
 */
export function sameServerSongs(music: Queue | null): { entry: Entry; i: number }[] {
  const server = currentEntry(music)?.server
  if (!music || !server) return []
  return music.items.flatMap((entry, i) => (entry.server === server && !entry.preview ? [{ entry, i }] : [])).slice(0, QUEUE_MAX)
}

/** What plays in an app, as its player sees it (the fields a report needs). */
export type PlayingSource = {
  title: string
  subtitle?: string | null
  poster?: string | null
  ref?: string
  kind?: 'video' | 'music'
  paused: boolean
  position: number
  duration: number
  volume?: number
  next?: () => void
  previous?: () => void
}

/** What plays, as remotes show it: the queue's songs (`sameServerSongs`), for music. */
export function playingReport(now: PlayingSource | null, music: Queue | null, at = Date.now()): AppPlaying | null {
  if (!now) return null
  const queued = now.kind === 'music' && music && !music.closed ? music : null
  const songs = sameServerSongs(queued)
  const index = songs.findIndex(({ i }) => i === queued?.index)
  return {
    ref: now.ref ?? '',
    title: now.title,
    subtitle: now.subtitle ?? null,
    poster: now.poster ?? null,
    kind: now.kind ?? 'video',
    position: now.position,
    at,
    duration: Number.isFinite(now.duration) ? now.duration : 0,
    paused: now.paused,
    volume: now.volume ?? 1,
    can: { next: !!now.next, previous: !!now.previous, seek: now.duration > 0 },
    queue: index >= 0 ? songs.map(({ entry }) => refOf(entry)) : [],
    index: index >= 0 ? index : null,
    shuffled: !!queued?.original,
    repeat: queued ? queued.repeat : null,
  }
}

/** What runs a command (passed in, so it can be checked without a real app). */
export type Levers = {
  navigate: (path: string) => void
  say: (text: string) => Promise<string>
  player: (command: PlayerControl) => ControlResult
  play: (items: string[], index: number, position?: number) => Promise<ControlResult>
  queue: (command: QueueEdit) => Promise<ControlResult>
  actions: () => AppAction[]
}

const PLAYER = ['pause', 'play', 'toggle', 'next', 'previous', 'stop', 'louder', 'softer', 'mute', 'seek', 'volume', 'jump']
/** Pages an agent may not open: they sign out or set up. */
const OFF_LIMITS = /^\/(login|sign-in|setup|connect|join)(\/|\?|$)/

/** Runs one command from an agent or another app: whether it worked, and what came of it in words. */
export async function runCommand(command: AppCommand, levers: Levers): Promise<ControlResult> {
  switch (command.type) {
    case 'navigate': {
      const { path } = command
      if (!path.startsWith('/') || path.startsWith('//') || OFF_LIMITS.test(path)) return { ok: false, message: `Can't open ${path}` }
      levers.navigate(path)
      return { ok: true, message: `Opened ${path}` }
    }
    case 'say':
      return { ok: true, message: await levers.say(command.text) }
    case 'player':
      if (!PLAYER.includes(command.command)) return { ok: false, message: `Unknown control ${command.command}` }
      return levers.player(command)
    case 'action': {
      const action = levers.actions().find((a) => a.id === command.id)
      if (!action) return { ok: false, message: `No action ${command.id} here` }
      await action.run()
      return { ok: true, message: action.label }
    }
    case 'play':
      return levers.play(command.items, command.index ?? 0, command.position ?? undefined)
    case 'queue':
      return levers.queue(command)
    default:
      // A newer server's command this app doesn't know yet.
      return { ok: false, message: 'Update this app to do that' }
  }
}

/** Who sent a command: an agent (an API token), or one of this person's other apps. */
export type From = 'agent' | 'app'
/** Agents need "Let agents control this app"; the person's own apps don't. */
export const mayRun = (from: From | undefined, allowAgents: boolean) => from === 'app' || allowAgents

/** The notice for a command from another app: "Paused from Office Mac". */
export const remoteNotice = (by: string, message: string) => `${message} from ${by}`
