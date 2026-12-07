import type { Schemas } from '@lithium/api-client'
import type { NowPlaying } from './mediaSession'
import { currentNow, nowPlaying } from './mediaSession'
import { type Playing, playerControl, playingReport } from './agentControl'
import { command, type OpenApp, otherApps, playingOf, tell, tooOld } from './remote'
import { unwrap } from '@lithium/core'
import { artworkColors } from './artworkColors'
import { addToQueue, current, entryLine, entryPoster, isMusic, jump, move, playableOf, playNext, playNow, queue, type Queue } from './queue'
import { activeKey, api, servers } from './servers'
import { isDesktop } from './desktop'
import { createStore } from './store'

/**
 * The desktop tray's mini player (`pages/tray.tsx`) is a view: this side, in the main window,
 * sends it what plays here and on the person's other apps (`tray-state`), and runs what it asks
 * (`tray-command`). It opens no server connection, so it never shows up as another app.
 */

export type TrayApp = { id: number; device: string; playing: Playing | null; tooOld: boolean }
/** A song of the queue; `index` is its place in the whole queue, `length` its seconds (0: unknown). */
export type TraySong = { key: string; index: number; title: string; line: string | null; poster: string | null; server: string; length: number }
export type TrayState = {
  /** What plays here, as remotes see it, and the server its artwork comes from. */
  here: Playing | null
  hereServer: string | null
  /** What comes after the playing song (at most `QUEUE_SHOWN`); empty when no music plays. */
  queue: TraySong[]
  /** The person's other open apps, on `appsServer`. */
  apps: TrayApp[]
  appsServer: string | null
  /** The playing entry's artwork palette, for the mini player to take on (null: the default theme). */
  colors: Schemas['Palette'] | null
}
/** A song, album or artist found to add (`line`: what places it, e.g. `Artist · Album`). */
export type TrayFound = { id: number; kind: string; title: string; line: string | null; poster: string | null; server: string }
/** Where `add` puts what was found: played now, right after this song, or at the end. */
export type TrayWhere = 'now' | 'next' | 'end'
/** `app`: another app's id; none: this app. */
/** `jump` plays the song at `index`; `move` puts the song `key` at `index` (both in the whole queue). */
export type TrayCommand = { app?: number; command: 'toggle' | 'next' | 'previous' | 'seek' | 'volume' | 'jump' | 'move' | 'search' | 'add'; position?: number; level?: number; index?: number; key?: string; query?: string; found?: TrayFound; where?: TrayWhere }

/** Songs the mini player lists after the playing one. */
const QUEUE_SHOWN = 100

/** What the mini player shows, from the last published now-playing and the other apps. */
export function trayState(
  entry: { now: NowPlaying; at: number } | null,
  music: Queue | null,
  apps: OpenApp[] | null,
  server: string | null,
): TrayState {
  return {
    here: entry && playingReport(entry.now, music, entry.at),
    hereServer: entry?.now.server ?? null,
    queue:
      // Not `music.closed`: a queue restored at start stays marked closed while its music plays.
      entry?.now.kind === 'music' && music
        ? music.items.slice(music.index + 1, music.index + 1 + QUEUE_SHOWN).map((song, i) => ({
            key: song.key,
            index: music.index + 1 + i,
            title: song.item.title,
            line: entryLine(song) ?? null,
            poster: entryPoster(song),
            server: song.server,
            length: song.item.length ?? 0,
          }))
        : [],
    apps: (apps ?? []).map((app) => ({ id: app.id, device: app.device, playing: playingOf(app), tooOld: tooOld(app) })),
    appsServer: server,
    colors: (entry && current(music)?.item.colors) || null,
  }
}

/** Songs the mini player's search lists. */
const FOUND_SHOWN = 30

/** The music on `server` whose title contains `query`, for the mini player to add. */
export async function trayFind(server: string, query: string): Promise<TrayFound[]> {
  if (!query.trim()) return []
  const answer = await unwrap(api(server).GET('/api/v1/search/everything', { params: { query: { q: query.trim(), limit: 60 } } }))
  return answer.items
    .filter((hit) => isMusic(hit.item.kind))
    .slice(0, FOUND_SHOWN)
    .map(({ item, context }) => ({ id: item.id, kind: item.kind, title: item.title, line: context ?? null, poster: item.poster_url ?? null, server }))
}

/** One list from each server's: in turns, so every server's best come first; at most `FOUND_SHOWN`. */
export function inTurns(lists: TrayFound[][]): TrayFound[] {
  const out: TrayFound[] = []
  for (let i = 0; out.length < FOUND_SHOWN && lists.some((l) => i < l.length); i++)
    for (const list of lists) if (list[i] && out.length < FOUND_SHOWN) out.push(list[i]!)
  return out
}

/** The music on every server in `keys` matching `query`; null when none of them answered. */
export async function trayFindAll(keys: string[], query: string): Promise<TrayFound[] | null> {
  const answers = await Promise.allSettled(keys.map((key) => trayFind(key, query)))
  const found = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []))
  return keys.length && !found.length ? null : inTurns(found)
}

/** Puts what was found in the queue: a song itself, an album or an artist as its songs. */
async function add(found: TrayFound, where: TrayWhere) {
  const songs = await playableOf(found.server, { item: found.id })
  if (!songs.length) return
  if (where === 'now') playNow(songs)
  else if (where === 'next') playNext(songs)
  else addToQueue(songs)
}

/** Runs a command from the mini player: here through the player, elsewhere through the server. */
function run(asked: TrayCommand) {
  const body = { type: 'player' as const, command: asked.command, position: asked.position, level: asked.level }
  if (asked.app != null) tell(command(asked.app, body))
  // The index counts in the whole queue here (not the report's songs).
  else if (asked.command === 'add') {
    if (asked.found && asked.where) void add(asked.found, asked.where).catch(() => {})
  } else if (asked.command === 'jump') jump(asked.index ?? -1)
  else if (asked.command === 'move') {
    // Only among what comes next: the playing song stays where it is.
    const state = queue.get()
    if (state && asked.key && asked.index != null && asked.index > state.index && asked.index < state.items.length) move(asked.key, asked.index)
  }
  else playerControl(body, currentNow(), queue.get())
}

/** The tray player setting, as the desktop app keeps it (null until read). */
export const trayPlayer = createStore<boolean | null>(null)

/** Reads the tray player setting from the desktop app. */
export async function loadTrayPlayer() {
  if (!isDesktop) return
  const { invoke } = await import('@tauri-apps/api/core')
  trayPlayer.set(await invoke<boolean>('tray_enabled'))
}

/** Turns the tray player on or off: its icon, and whether closing the window keeps Lithium running. */
export async function setTrayPlayer(on: boolean) {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('tray_enable', { on })
  trayPlayer.set(on)
}

type Palette = Schemas['Palette']
/** Albums' palettes by `server:id` (null: it has none), read once each. */
const albumPalettes = new Map<string, Palette | null>()

/**
 * A song carries no palette of its own (its album has it): the album's, once read. Unknown yet,
 * it's read and `then` runs once it's there.
 */
export function albumPalette(music: Queue | null, then: () => void, read = readAlbumPalette): Palette | null {
  const entry = current(music)
  if (!entry || entry.item.colors || entry.albumId == null) return null
  const key = `${entry.server}:${entry.albumId}`
  if (albumPalettes.has(key)) return albumPalettes.get(key)!
  albumPalettes.set(key, null)
  read(entry.server, entry.albumId).then(
    (colors) => {
      albumPalettes.set(key, colors)
      if (colors) then()
    },
    // Unreadable now (offline): asked again next time.
    () => albumPalettes.delete(key),
  )
  return null
}

const readAlbumPalette = (server: string, id: number) =>
  unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id } } })).then((album) => album.colors ?? null)

const NOTED = 'lithium-tray-noted'
/** Quiet time before the mini player is told what changed. */
const SETTLE_MS = 150

/** In the main window of the desktop app: feeds the tray's mini player. Returns its undo. */
export async function installDesktopTray(): Promise<(() => void) | undefined> {
  if (!isDesktop) return
  const [{ listen, emitTo }, { invoke }] = await Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core')])
  const sendNow = () => {
    const music = queue.get()
    const state = trayState(nowPlaying.get(), music, otherApps.get(), activeKey())
    // Artwork colours turned off on this device: the mini player keeps the default theme too.
    const colors = artworkColors.get() ? state.colors ?? (state.here && albumPalette(music, sendNow)) : null
    void emitTo('tray', 'tray-state', { ...state, colors }).catch(() => {})
  }
  // A song change moves the queue, then swaps the player (briefly paused, with no duration yet):
  // one message once it settles, not each step, or the mini player flickers.
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = () => {
    clearTimeout(timer)
    timer = setTimeout(sendNow, SETTLE_MS)
  }
  const stops: (() => void)[] = [nowPlaying.subscribe(send), otherApps.subscribe(send), queue.subscribe(send), artworkColors.subscribe(send), () => clearTimeout(timer)]
  stops.push(await listen('tray-hello', sendNow))
  stops.push(
    await listen<TrayCommand>('tray-command', ({ payload }) => {
      if (payload.command !== 'search') return run(payload)
      // The answer names its query: the mini player keeps only the one for what it shows.
      // Every server this app is signed in to: songs, albums and artists from all of them.
      const signedIn = servers.get().filter((s) => s.user).map((s) => s.key)
      const query = payload.query ?? ''
      const answer = (found: TrayFound[] | null) => void emitTo('tray', 'tray-found', { query, found }).catch(() => {})
      if (!signedIn.length) return answer(null)
      void trayFindAll(signedIn, query).then(answer)
    }),
  )
  // The first time the window closes: Lithium is still there, in the tray.
  stops.push(
    await listen('window-hidden', () => {
      if (localStorage.getItem(NOTED)) return
      localStorage.setItem(NOTED, '1')
      const where = navigator.userAgent.includes('Mac') ? 'menu bar' : 'system tray'
      void invoke('notify', { title: 'Lithium is still running', body: `Music keeps playing. Find Lithium in the ${where}, or quit it from there.`, tag: 'tray' }).catch(() => {})
    }),
  )
  sendNow()
  return () => stops.forEach((stop) => stop())
}
