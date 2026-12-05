import type { Schemas } from '@lithium/api-client'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { paletteCommands } from './commandPalette'
import { shell } from './connection'
import { reportApp, sendEvent, useEvents } from './events'
import { useNav } from './nav'
import { current, queue } from './queue'
import { createStore } from './store'
import { actForAgent, playerForAgent } from './voice'

/**
 * Agents drive this app through the server (`/api/v1/apps`, the MCP `app_*` tools): it reports
 * what it shows on its event connection, and runs the `app.command`s sent to it, answering each.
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

/** The actions of what's open (the title page, the players), runnable. */
export function openActions(): Action[] {
  return Object.entries(paletteCommands.get()).flatMap(([key, group]) =>
    group.items.flatMap((item) => (item.run ? [{ id: `${key}:${item.id}`, label: item.label, run: item.run }] : [])),
  )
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
  }
}

/** What runs a command (passed in, so it can be checked without a real app). */
export type Levers = {
  navigate: (path: string) => void
  say: (text: string) => Promise<string>
  player: (command: string) => string
  actions: () => Action[]
}

const PLAYER = ['pause', 'play', 'next', 'previous', 'stop', 'louder', 'softer', 'mute']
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
      return { ok: true, message: levers.player(command.command) }
    case 'action': {
      const action = levers.actions().find((a) => a.id === command.id)
      if (!action) return { ok: false, message: `No action ${command.id} here` }
      await action.run()
      return { ok: true, message: action.label }
    }
  }
}

/**
 * Agent control on this device, mounted once: reports what's shown while allowed (the page, what's
 * open and plays), and runs commands sent to it.
 */
export function useAgentControl() {
  const { allow } = agentControl.use()
  const location = useLocation()
  const navigate = useNav()
  const page = location.pathname + location.search
  const commands = paletteCommands.use()
  const music = queue.use()
  const playing = current(music)

  useEffect(() => {
    if (!allow) return reportApp(null)
    // A burst of changes (a page opening) sends one report.
    const timer = setTimeout(() => reportApp(appReport(page)), 300)
    return () => clearTimeout(timer)
  }, [allow, page, commands, playing?.key, music?.paused, music?.closed])

  const levers: Levers = {
    navigate: (path) => void navigate(path),
    say: (text) => actForAgent(text),
    player: (command) => playerForAgent(command as Parameters<typeof playerForAgent>[0]),
    actions: openActions,
  }

  useEvents((event) => {
    if (event.type !== 'app.command' || !agentControl.get().allow) return
    const { id, command, by, person } = event.data as { id: number; command: AppCommand; by: string; person: string }
    agentActivity.set({ by, person, at: Date.now() })
    void runCommand(command, levers)
      .catch((e: Error) => ({ ok: false, message: e.message }))
      // Its answer says what's shown after: give a navigation time to land.
      .then((result) => setTimeout(() => sendEvent(event.server, { type: 'reply', data: { id, ...result, report: appReport(currentPage()) } }), 400))
  })
}

/** The page shown now (read when answering, after the command moved it). */
function currentPage() {
  return location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname + location.search
}
