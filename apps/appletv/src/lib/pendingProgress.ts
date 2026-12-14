// Progress made while the server can't be reached (a dropped network): kept on the device and sent
// once it answers again, as its own play at the time it happened (web lib/offline/progress.ts).
import { type PendingPlay, pendingPlay } from '@lithium/core'
import { storage } from './storage'

const KEY = 'pending-progress'
/** At most this many titles kept (the store holds small values). */
const MOST = 20

export type Pending = PendingPlay & { server: string; itemId: number }

async function read(): Promise<Record<string, Pending>> {
  try {
    return JSON.parse((await storage.get(KEY)) ?? '{}') as Record<string, Pending>
  } catch {
    return {}
  }
}

/** Adds a report the server didn't get. */
export async function queueProgress(server: string, itemId: number, position: number, duration: number, now = Date.now()) {
  const all = await read()
  const key = `${server} ${itemId}`
  all[key] = { server, itemId, ...pendingPlay(all[key], position, duration, now) }
  const kept = Object.entries(all)
    .sort(([, a], [, b]) => b.lastAt - a.lastAt)
    .slice(0, MOST)
  await storage.set(KEY, JSON.stringify(Object.fromEntries(kept))).catch(() => {})
}

let flushing = false
/** Sends what server `server` hasn't got through `send` (it throws when the server can't be reached); what it refuses is dropped. */
export async function flushProgress(server: string, send: (p: Pending) => Promise<unknown>) {
  if (flushing) return
  flushing = true
  try {
    const all = await read()
    const mine = Object.entries(all).filter(([, p]) => p.server === server)
    if (!mine.length) return
    for (const [key, p] of mine) {
      try {
        await send(p)
        delete all[key]
      } catch {
        // Still out of reach: kept for the next try.
      }
    }
    await storage.set(KEY, JSON.stringify(all)).catch(() => {})
  } finally {
    flushing = false
  }
}
