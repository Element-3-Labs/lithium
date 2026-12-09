import type { NowPlaying } from './mediaSession'
import { nowPlaying } from './mediaSession'
import { isDesktop } from './desktop'
import { createStore } from './store'

/**
 * Discord's "Listening to", in the desktop app: the music playing here, sent to the native side
 * (`discord.rs`), which shows it as the person's Discord status. Off by default, kept on the device.
 */

/** What `discord_update` shows: seconds for `duration` (0: unknown) and `position`. */
export type DiscordUpdate = { title: string; artist: string; album: string | null; duration: number; position: number; paused: boolean; cover: string | null }

/** What Discord shows for the last published now-playing at `at` (ms); null: nothing (cleared). */
export function discordUpdate(entry: { now: NowPlaying; at: number } | null, at: number): DiscordUpdate | null {
  const now = entry?.now
  if (!entry || !now || now.kind !== 'music' || now.paused) return null
  const position = now.position + (at - entry.at) / 1000
  return {
    title: now.title,
    artist: now.artist ?? now.subtitle ?? '',
    album: now.album || null,
    duration: Number.isFinite(now.duration) && now.duration > 0 ? now.duration : 0,
    position: Number.isFinite(position) ? Math.max(0, position) : 0,
    paused: false,
    // shortcut: artwork is served by the person's server, behind its sign-in (and often on the
    // LAN): never sent to Discord, which shows the Discord application's `lithium` image instead.
    // A cover needs the server to issue public, tokenless artwork links.
    cover: null,
  }
}

/** The same song shown from the same moment (within 2 s): a volume change doesn't send it again. */
export function shownAs(update: DiscordUpdate | null, at: number): string | null {
  if (!update) return null
  const started = Math.round((at / 1000 - update.position) / 2)
  return JSON.stringify([update.title, update.artist, update.album, update.duration, update.cover, started])
}

const KEY = 'lithium-discord-presence'
function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

/** "Show what I listen to on Discord" (off by default, kept on this device). */
export const discordPresence = createStore(readOn())

export function setDiscordPresence(on: boolean) {
  discordPresence.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: applies until the app restarts.
  }
}

/** Whether this desktop app was built with a Discord application id (null until asked). */
export const discordAvailable = createStore<boolean | null>(null)

let asked: Promise<boolean> | null = null
/** Asks the desktop app once whether it can talk to Discord; false in a browser. */
export function loadDiscordAvailable(): Promise<boolean> {
  if (!isDesktop) return Promise.resolve(false)
  asked ??= import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke<boolean>('discord_available'))
    .catch(() => false)
    .then((available) => {
      discordAvailable.set(available)
      return available
    })
  return asked
}

/** Quiet time before Discord is told what changed (a song change takes a few steps). */
const SETTLE_MS = 300

/** In the desktop app's main window: keeps the Discord status in step with what plays. Returns its undo. */
export async function installDiscordPresence(): Promise<(() => void) | undefined> {
  if (!(await loadDiscordAvailable())) return
  const { invoke } = await import('@tauri-apps/api/core')
  let shown: string | null = null
  const sendNow = () => {
    const at = Date.now()
    const update = discordPresence.get() ? discordUpdate(nowPlaying.get(), at) : null
    const key = shownAs(update, at)
    if (key === shown) return
    shown = key
    void (update ? invoke('discord_update', { update }) : invoke('discord_clear')).catch(() => {})
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = () => {
    clearTimeout(timer)
    timer = setTimeout(sendNow, SETTLE_MS)
  }
  const stops = [nowPlaying.subscribe(send), discordPresence.subscribe(send)]
  sendNow()
  return () => {
    clearTimeout(timer)
    stops.forEach((stop) => stop())
    if (shown) void invoke('discord_clear').catch(() => {})
  }
}
