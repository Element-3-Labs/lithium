import type { Schemas } from '@lithium/api-client'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { paletteCommands, paletteRows } from './commandPalette'
import { shell } from './connection'
import { bringToFront, isDesktop } from './desktop'
import { reportApp, sendEvent, useEvents } from './events'
import { useNav } from './nav'
import { currentNow, type NowPlaying, nowPlaying, previous } from './mediaSession'
import { addToQueue, clearUpcoming, current, type Entry, jump, move, playNext, playNowFrom, queue, type Queue, remove, type Repeat, setRepeat, shuffleQueue, startRadio, toEntries, unshuffleQueue } from './queue'
import { api, inUse, servers } from './servers'
import { createStore } from './store'
import { unwrap } from '@lithium/core'
import { actForAgent, playerForAgent } from './voice'

/**
 * Agents (the MCP `app_*` tools) and this person's other apps (the Remote panel) drive this app
 * through the server (`/api/v1/apps`): it reports what it shows and plays on its event connection,
 * and runs the `app.command`s sent to it, answering each.
 */

export type AppCommand = Schemas['AppCommand']
export type AppReport = Schemas['AppReport']

const ALLOW_KEY = 'lithium-agent-control'
function readAllow(): boolean {
  try {
    return localStorage.getItem(ALLOW_KEY) !== 'false'
  } catch {
    return true
  }
}

/** "Let agents control this app": on by default, per device. */
export const agentControl = createStore({ allow: readAllow() })
export function setAgentControl(allow: boolean) {
  try {
    localStorage.setItem(ALLOW_KEY, String(allow))
  } catch {
    // Storage off: the choice lasts until the page closes.
  }
  agentControl.set({ allow })
}

/** The last agent command here: who sent it, when (for the chip). */
export const agentActivity = createStore<{ by: string; person: string; at: number } | null>(null)

/** An action of what's open, as agents see it: `<registrant>:<item id>`. */
type Action = { id: string; label: string; run: () => unknown }

/**
 * The actions of what's open (the title page, the players), then the palette's fixed rows (Go to,
 * views, actions: `go:<path>`, `view:…`, `do:<action>`), runnable.
 */
export function openActions(): Action[] {
  const open = Object.entries(paletteCommands.get()).flatMap(([key, group]) =>
    group.items.flatMap((item) => (item.run ? [{ id: `${key}:${item.id}`, label: item.label, run: item.run }] : [])),
  )
  return [...open, ...paletteRows.get()]
}

export type Playing = Schemas['AppPlaying']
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
  const server = current(music)?.server
  if (!music || !server) return []
  return music.items.flatMap((entry, i) => (entry.server === server && !entry.preview ? [{ entry, i }] : [])).slice(0, QUEUE_MAX)
}

/** What plays, as remotes show it: the queue's songs (`sameServerSongs`), for music. */
export function playingReport(now: NowPlaying | null, music: Queue | null, at = Date.now()): Playing | null {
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

/** What this app shows now. */
export function appReport(page: string): AppReport {
  const music = queue.get()
  const playing = current(music)
  const titles = Object.values(paletteCommands.get()).map((g) => g.title)
  return {
    page,
    title: titles[0] ?? null,
    now_playing: playing && !music?.closed ? [playing.item.title, playing.artist].filter(Boolean).join(' · ') : null,
    paused: music && !music.closed ? music.paused : null,
    actions: openActions().map(({ id, label }) => ({ id, label })),
    platform: !shell() ? 'browser' : shell()!.tv ? 'tv' : 'desktop',
    playing: playingReport(currentNow(), music),
    agents: agentControl.get().allow,
  }
}

type PlayerCommand = Extract<AppCommand, { type: 'player' }>
type Result = { ok: boolean; message: string }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** A browser plays sound only once its page was clicked (after each load): the sender is told. */
function blockedFromPlaying(): Result | null {
  if (isDesktop || navigator.userActivation?.hasBeenActive !== false) return null
  return { ok: false, message: 'That browser plays only after a click on its page' }
}

/** A player control from another app or an agent, on what plays here (video or music). */
export function playerControl(command: PlayerCommand, now: NowPlaying | null, music: Queue | null): Result {
  const { command: name } = command
  // Volume steps go through the player's own voice volume (it remembers them).
  if (name === 'louder' || name === 'softer' || name === 'mute') return { ok: true, message: playerForAgent(name) }
  if (!now) return { ok: false, message: 'Nothing is playing' }
  switch (name) {
    case 'toggle':
      if (now.paused) {
        const blocked = blockedFromPlaying()
        if (blocked) return blocked
      }
      now.toggle()
      return { ok: true, message: now.paused ? 'Playing' : 'Paused' }
    case 'play': {
      if (!now.paused) return { ok: true, message: 'Playing' }
      const blocked = blockedFromPlaying()
      if (blocked) return blocked
      now.toggle()
      return { ok: true, message: 'Playing' }
    }
    case 'pause':
      if (!now.paused) now.toggle()
      return { ok: true, message: 'Paused' }
    case 'seek': {
      const to = Math.max(0, Math.min(command.position ?? 0, now.duration > 0 ? now.duration : Infinity))
      if (!now.seek) return { ok: false, message: "Can't seek a live stream" }
      if (!(now.duration > 0)) return { ok: false, message: "Can't seek this yet" }
      now.seek(to)
      return { ok: true, message: `Moved to ${clock(to)}` }
    }
    case 'volume':
      if (!now.setVolume) return { ok: false, message: 'No volume control here' }
      now.setVolume(command.level ?? 1)
      return { ok: true, message: `Volume ${Math.round((command.level ?? 1) * 100)}%` }
    case 'next':
      if (!now.next) return { ok: false, message: 'Nothing after this' }
      now.next()
      return { ok: true, message: 'Next' }
    case 'previous':
      previous(now)
      return { ok: true, message: 'Previous' }
    case 'stop':
      now.stop?.()
      return { ok: true, message: 'Stopped' }
    case 'jump': {
      // The index counts in the report's queue.
      const song = now.kind === 'music' ? sameServerSongs(music)[command.index ?? -1] : undefined
      if (!song) return { ok: false, message: 'No such song in the queue' }
      jump(song.i)
      return { ok: true, message: `Playing ${song.entry.item.title}` }
    }
    default:
      return { ok: false, message: `Unknown control ${name}` }
  }
}

/** `s-<server key>-<id>` refs, as reports carry them. */
export function parseRef(ref: string): { server: string; id: number } | null {
  const match = /^s-(.+)-(\d+)$/.exec(ref)
  return match ? { server: match[1]!, id: Number(match[2]) } : null
}

const signedIn = (server: string) => servers.get().some((s) => s.key === server && inUse(s))

/** The songs of `refs` on `server` this app can play (the others left out), in their order. */
async function findHere(refs: string[], server: string): Promise<Entry[]> {
  // shortcut: songs of other servers are left out; moving them needs one lookup per server.
  const ids = refs.map(parseRef).flatMap((r) => (r && r.server === server ? [r.id] : []))
  if (!ids.length) return []
  return toEntries(server, await unwrap(api(server).POST('/api/v1/items/playable', { body: { ids } })))
}

/** "3 of 4" when some were left out. */
const outOf = (found: number, asked: number) => (found < asked ? ` (${found} of ${asked})` : '')

/** A radio library's station (played live) or radio (its music), asked alone: `null` when it's neither. */
async function playRadioHere(server: string, id: number): Promise<Result | null> {
  const item = await unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id } } })).catch(() => null)
  if (item?.kind === 'station') playNowFrom(toEntries(server, [item]), 0, 0)
  else if (item?.kind === 'mix') startRadio(server, { mix: item.id }, item.title)
  else return null
  return { ok: true, message: `Playing ${item.title}` }
}

/**
 * Starts another app's queue here: the songs of one server this app is signed in to, from `index`.
 * A station or a radio, asked alone, plays as the radio library plays it (Home Assistant sends them).
 */
export async function playHere(items: string[], index: number, position = 0): Promise<Result> {
  const start = parseRef(items[index] ?? '')
  if (!start || !signedIn(start.server)) return { ok: false, message: "This app isn't signed in to that server" }
  const entries = await findHere(items, start.server)
  if (!entries.length) return (items.length === 1 && (await playRadioHere(start.server, start.id))) || { ok: false, message: 'None of these can play here' }
  const at = Math.max(0, entries.findIndex((e) => e.item.id === start.id))
  playNowFrom(entries, at, position)
  return { ok: true, message: `Playing ${entries[at]!.item.title}${outOf(entries.length, items.length)}` }
}

type QueueCommand = Extract<AppCommand, { type: 'queue' }>

/** Another app's edit of this queue, counted in what the report showed (`sameServerSongs`). */
export async function editQueue(command: QueueCommand, music: Queue | null): Promise<Result> {
  const refs = command.refs ?? []
  if (command.action === 'next' || command.action === 'append') {
    const first = parseRef(refs[0] ?? '')
    if (!first || !signedIn(first.server)) return { ok: false, message: "This app isn't signed in to that server" }
    const entries = await findHere(refs, first.server)
    if (!entries.length) return { ok: false, message: 'None of these can play here' }
    ;(command.action === 'next' ? playNext : addToQueue)(entries)
    const what = entries.length === 1 ? entries[0]!.item.title : `${entries.length} songs`
    return { ok: true, message: `${command.action === 'next' ? 'Playing next' : 'Added to the queue'}: ${what}${outOf(entries.length, refs.length)}` }
  }
  const songs = sameServerSongs(music)
  if (!songs.length) return { ok: false, message: 'Nothing is queued' }
  const changed = { ok: false, message: 'The queue changed; try again' }
  switch (command.action) {
    case 'move': {
      const song = songs[command.index ?? -1]
      const target = songs[command.to ?? -1]
      if (!song || !target || refOf(song.entry) !== refs[0]) return changed
      move(song.entry.key, target.i)
      return { ok: true, message: `Moved ${song.entry.item.title}` }
    }
    case 'remove': {
      const keys = songs.filter(({ entry }) => refs.includes(refOf(entry))).map(({ entry }) => entry.key)
      if (!keys.length) return changed
      remove(keys)
      return { ok: true, message: keys.length === 1 ? 'Removed 1 song' : `Removed ${keys.length} songs` }
    }
    case 'clear':
      clearUpcoming()
      return { ok: true, message: 'Up next cleared' }
    case 'shuffle':
      shuffleQueue()
      return { ok: true, message: 'Shuffled' }
    case 'unshuffle':
      unshuffleQueue()
      return { ok: true, message: 'Back in order' }
    case 'repeat':
      if (command.mode !== 'off' && command.mode !== 'all' && command.mode !== 'one') return { ok: false, message: 'Repeat is off, all or one' }
      setRepeat(command.mode as Repeat)
      return { ok: true, message: `Repeat ${command.mode}` }
    default:
      return { ok: false, message: `Unknown queue edit ${command.action}` }
  }
}

/** What runs a command (passed in, so it can be checked without a real app). */
export type Levers = {
  navigate: (path: string) => void
  say: (text: string) => Promise<string>
  player: (command: PlayerCommand) => Result
  play: (items: string[], index: number, position?: number) => Promise<Result>
  queue: (command: QueueCommand) => Promise<Result>
  actions: () => Action[]
}

const PLAYER = ['pause', 'play', 'toggle', 'next', 'previous', 'stop', 'louder', 'softer', 'mute', 'seek', 'volume', 'jump']
/** Pages an agent may not open: they sign out or set up. */
const OFF_LIMITS = /^\/(login|setup|connect|join)(\/|\?|$)/

/** Runs one agent command: whether it worked, and what came of it in words. */
export async function runCommand(command: AppCommand, levers: Levers): Promise<{ ok: boolean; message: string }> {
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

/** What runs commands in this app: its player, queue, pages and actions. */
export function localLevers(navigate: (path: string) => unknown): Levers {
  return {
    navigate: (path) => void navigate(path),
    say: (text) => actForAgent(text),
    player: (command) => playerControl(command, currentNow(), queue.get()),
    play: playHere,
    queue: (command) => editQueue(command, queue.get()),
    actions: openActions,
  }
}

/** Who sent a command: an agent (an API token), or one of this person's other apps. */
export type From = 'agent' | 'app'
/** Agents need "Let agents control this app"; the person's own apps don't. */
export const mayRun = (from: From | undefined, allowAgents: boolean) => from === 'app' || allowAgents

/** The notice for a command from another app: "Paused from Office Mac". */
export const remoteNotice = (by: string, message: string) => `${message} from ${by}`

/** The last command from another of this person's apps (for the notice). */
export const remoteActivity = createStore<{ by: string; message: string; at: number } | null>(null)

/**
 * Agents and this person's other apps drive this one, mounted once: reports what's shown (the
 * page, what's open and plays), and runs the commands sent to it (agents only while allowed).
 */
export function useAgentControl() {
  const { allow } = agentControl.use()
  const location = useLocation()
  const navigate = useNav()
  const page = location.pathname + location.search
  const commands = paletteCommands.use()
  const rows = paletteRows.use()
  const music = queue.use()
  // What plays changed in a way a remote shows (not every second).
  const shared = nowPlaying.use()

  useEffect(() => {
    // Always reported: other apps of this person show it; the setting only keeps agents out.
    // A burst of changes (a page opening) sends one report.
    const timer = setTimeout(() => reportApp(appReport(page)), 300)
    return () => clearTimeout(timer)
    // Any change of the queue (order, songs, shuffle, repeat) is a new state to show.
  }, [allow, page, commands, rows, music?.items, music?.index, music?.repeat, music?.original, music?.paused, music?.closed, shared?.at])

  const levers = localLevers(navigate)

  useEvents((event) => {
    if (event.type !== 'app.command') return
    const { id, command, by, person, from } = event.data as { id: number; command: AppCommand; by: string; person: string; from?: From }
    const reply = (result: Result) => setTimeout(() => sendEvent(event.server, { type: 'reply', data: { id, ...result, report: appReport(currentPage()) } }), 400)
    if (!mayRun(from, agentControl.get().allow)) return void reply({ ok: false, message: 'Agents may not control this app (turned off on it)' })
    if (from !== 'app') agentActivity.set({ by, person, at: Date.now() })
    void runCommand(command, levers)
      .catch((e: Error) => ({ ok: false, message: e.message }))
      .then((result) => {
        if (from === 'app' && result.ok) remoteActivity.set({ by, message: result.message, at: Date.now() })
        // "Open in Lithium" from Raycast, an agent or another app: show the page, even from another Space or desktop.
        if (command.type === 'navigate' && result.ok) void bringToFront().catch(() => {})
        return result
      })
      // Its answer says what's shown after: give a navigation time to land.
      .then(reply)
  })
}

/** Reports what this app shows now, at once (after it was renamed, say). */
export const reportNow = () => reportApp(appReport(currentPage()))

/** The page shown now (read when answering, after the command moved it). */
function currentPage() {
  return location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname + location.search
}
