import { ApiError, pendingPlay, unwrap } from '@lithium/core'

/** The request never reached the server (offline, server down): as opposed to the server refusing it. */
export const unreachable = (e: unknown) => !(e instanceof ApiError) || e.status === 0
import { api, entry } from '@/lib/servers'
import * as db from './db'

/** Progress made without the server, one record per item: the last position, and the time played. */
export type Pending = { key: string; server: string; /** The account it was played by: sent only while it's the one signed in (profiles switch people). */ user?: string; itemId: number; position: number; duration: number; playedAt: string; seconds: number; lastPosition: number; lastAt: number }

const keyOf = (server: string, itemId: number, user = '') => `progress ${server} ${itemId} ${user}`

/** Adds a report the server didn't get: the position, and the seconds played since the last one (at most the time that passed). */
export async function queueProgress(server: string, itemId: number, position: number, duration: number, now = Date.now()) {
  const user = entry(server)?.user?.uid ?? ''
  const key = keyOf(server, itemId, user)
  const [had] = (await db.all<Pending>(key)).filter((p) => p.key === key)
  await db.put(key, { ...nextPending(had, server, itemId, position, duration, now), key, user })
}

/** The queued record after one more report (the rule: `pendingPlay`). */
export function nextPending(had: Pending | undefined, server: string, itemId: number, position: number, duration: number, now: number): Pending {
  return { key: keyOf(server, itemId), server, itemId, ...pendingPlay(had, position, duration, now) }
}

/** Sends queued progress to its servers (with when it happened); what a server refuses is dropped, what can't reach it stays. */
let flushing: Promise<void> | null = null
/** One at a time (a call while one runs joins it): the same play is never sent twice. */
export function flushProgress(): Promise<void> {
  flushing ??= sendPending().finally(() => (flushing = null))
  return flushing
}

async function sendPending() {
  const pending = await db.all<Pending>('progress ').catch((): Pending[] => [])
  for (const p of pending) {
    // Someone else's play waits until they're signed in again.
    if (p.user && entry(p.server)?.user?.uid !== p.user) continue
    try {
      await unwrap(
        api(p.server).PUT('/api/v1/items/{id}/progress', {
          params: { path: { id: p.itemId } },
          body: { position: p.position, duration: p.duration, played_at: p.playedAt, played_seconds: p.seconds },
          // A server out of reach can leave a request hanging for minutes (a tunnel): it waits for the next try.
          signal: AbortSignal.timeout(15_000),
        }),
      )
    } catch (e) {
      // Still offline: try again later. Refused (gone, not allowed): nothing more to do with it.
      if (unreachable(e)) continue
    }
    await db.remove(p.key)
  }
}
