import { ApiError, unwrap } from '@lithium/core'

/** The request never reached the server (offline, server down): as opposed to the server refusing it. */
export const unreachable = (e: unknown) => !(e instanceof ApiError) || e.status === 0
import { api, entry } from '@/lib/servers'
import * as db from './db'

/** Progress made without the server, one record per item: the last position, and the time played. */
export type Pending = { key: string; server: string; /** The account it was played by: sent only while it's the one signed in (households switch people). */ user?: string; itemId: number; position: number; duration: number; playedAt: string; seconds: number; lastPosition: number; lastAt: number }

const keyOf = (server: string, itemId: number, user = '') => `progress ${server} ${itemId} ${user}`

/** Adds a report the server didn't get: the position, and the seconds played since the last one (at most the time that passed). */
export async function queueProgress(server: string, itemId: number, position: number, duration: number, now = Date.now()) {
  const user = entry(server)?.user?.uid ?? ''
  const key = keyOf(server, itemId, user)
  const [had] = (await db.all<Pending>(key)).filter((p) => p.key === key)
  await db.put(key, { ...nextPending(had, server, itemId, position, duration, now), key, user })
}

/** The queued record after one more report: the seconds played grow by how far the position moved forward, at most the time that passed (seeking ahead isn't watching). */
export function nextPending(had: Pending | undefined, server: string, itemId: number, position: number, duration: number, now: number): Pending {
  const elapsed = had ? (now - had.lastAt) / 1000 : 0
  const played = had ? Math.min(Math.max(position - had.lastPosition, 0), elapsed + 5) : 0
  return { key: keyOf(server, itemId), server, itemId, position, duration, playedAt: new Date(now).toISOString(), seconds: (had?.seconds ?? 0) + played, lastPosition: position, lastAt: now }
}

/** Sends queued progress to its servers (with when it happened); what a server refuses is dropped, what can't reach it stays. */
export async function flushProgress() {
  const pending = await db.all<Pending>('progress ').catch((): Pending[] => [])
  for (const p of pending) {
    // Someone else's play waits until they're signed in again.
    if (p.user && entry(p.server)?.user?.uid !== p.user) continue
    try {
      await unwrap(
        api(p.server).PUT('/api/v1/items/{id}/progress', {
          params: { path: { id: p.itemId } },
          body: { position: p.position, duration: p.duration, played_at: p.playedAt, played_seconds: p.seconds },
        }),
      )
    } catch (e) {
      // Still offline: try again later. Refused (gone, not allowed): nothing more to do with it.
      if (unreachable(e)) continue
    }
    await db.remove(p.key)
  }
}

/**
 * Saves the progress of the copy playing on the other copies of the same title (other servers,
 * other libraries), so it's watched and resumable from any of them. A copy that can't be reached
 * now is kept on the device and sent later, like offline plays.
 */
export function mirrorProgress(copies: { server: string; item: { id: number } }[] | undefined, server: string, id: number, body: { position: number; duration: number }) {
  // Only for the item the copies belong to (not an episode the player moved on to by itself).
  if (!copies?.some((c) => c.server === server && c.item.id === id)) return
  for (const copy of copies) {
    if (copy.server === server && copy.item.id === id) continue
    // Not `unwrap`: a refusal here (the copy gone) isn't the person's session ending.
    api(copy.server)
      .PUT('/api/v1/items/{id}/progress', { params: { path: { id: copy.item.id } }, body, keepalive: true })
      .catch(() => queueProgress(copy.server, copy.item.id, body.position, body.duration))
  }
}
