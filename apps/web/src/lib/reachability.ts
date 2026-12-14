import { useEffect, useRef, useState } from 'react'
import { createStore } from './store'

/** Whether each server answered last (`false`: it didn't). A server never heard from counts as up. */
export const reachable = createStore<Record<string, boolean>>({})

/** Whether this device has a network at all; without one, every server counts as down. */
export const online = createStore(typeof navigator === 'undefined' || navigator.onLine)
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => online.set(true))
  window.addEventListener('offline', () => online.set(false))
}

/** Records how server `key` just answered (or didn't). */
export function markReachable(key: string, ok: boolean) {
  if (reachable.get()[key] !== ok) reachable.set((all) => ({ ...all, [key]: ok }))
}

/** How long a closed events socket may stay closed before the server is checked: a restart rides it out. */
export const GRACE_MS = 4000
const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** The events socket of `key` opened: the server is up. */
export function socketOpened(key: string) {
  clearTimeout(timers.get(key))
  timers.delete(key)
  markReachable(key, true)
}

/** The events socket of `key` closed: unless it reopens within the grace time, `check` asks the server. */
export function socketClosed(key: string, check: () => void) {
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      check()
    }, GRACE_MS),
  )
}

const MESSAGES_KEY = 'lithium.unavailableMessages'

function readMessages(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(MESSAGES_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Each server's message for when it doesn't answer, kept on the device since the server can't send it then. */
export const messages = createStore<Record<string, string>>(typeof localStorage === 'undefined' ? {} : readMessages())

/** Remembers the latest message of server `key` (null or empty: none). */
export function setMessage(key: string, message: string | null | undefined) {
  const current = messages.get()
  if ((current[key] ?? '') === (message ?? '')) return
  const { [key]: _old, ...rest } = current
  const next = message ? { ...rest, [key]: message } : rest
  messages.set(next)
  try {
    localStorage.setItem(MESSAGES_KEY, JSON.stringify(next))
  } catch {
    // Private mode or a full disk: the message lives in memory only.
  }
}

/** A test of whether a server doesn't answer, for lists of tiles or libraries. */
export function useDownTest(): (key: string) => boolean {
  const all = reachable.use()
  const up = online.use()
  return (key) => !up || all[key] === false
}

/** Whether server `key` is up as far as this device knows. */
export function useReachable(key: string): boolean {
  return !useDownTest()(key)
}

/** Those of `keys` whose server doesn't answer. */
export function useUnreachable(keys: string[]): string[] {
  return keys.filter(useDownTest())
}

/** A count that goes up each time one of `keys` answers again: a dependency for reloading what failed. */
export function useComeback(keys: string[]): number {
  const down = useUnreachable(keys).join(' ')
  const previous = useRef(down)
  const [count, setCount] = useState(0)
  useEffect(() => {
    const now = new Set(down.split(' '))
    if (previous.current.split(' ').some((key) => key && !now.has(key))) setCount((c) => c + 1)
    previous.current = down
  }, [down])
  return count
}

/**
 * Calls `back(key)` each time server `key` answers again after it didn't (a tunnel's end, the
 * server restarted), and with no key when the device's network comes back. Returns the unsubscribe.
 */
export function onComeback(back: (key?: string) => void): () => void {
  let seen = reachable.get()
  let up = online.get()
  const offReach = reachable.subscribe(() => {
    const now = reachable.get()
    for (const [key, ok] of Object.entries(now)) if (ok && seen[key] === false) back(key)
    seen = now
  })
  const offOnline = online.subscribe(() => {
    if (online.get() && !up) back()
    up = online.get()
  })
  return () => {
    offReach()
    offOnline()
  }
}

/** Server `key`'s message for when it doesn't answer, if its owner wrote one. */
export function useUnavailableMessage(key: string | null | undefined): string | null {
  const all = messages.use()
  return (key && all[key]) || null
}
