import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { browserCapabilities } from '@/lib/capabilities'
import { localSession } from '@/lib/offline/player'
import { absolute, api } from '@/lib/servers'

type PlaybackSession = Schemas['PlaybackSession']

/** The queue's next song, ready: its session started and its opening buffered in an element of its own. */
export type Prepared = { key: string; server: string; session: PlaybackSession; element: HTMLAudioElement }

let slot: Prepared | null = null
let preparing: string | null = null

/** Lets an unused prepared song go: its element emptied, its session stopped. */
function release(prepared: Prepared) {
  prepared.element.removeAttribute('src')
  prepared.element.load()
  if (prepared.session.session_id !== 'local')
    void api(prepared.server).DELETE('/api/v1/playback/{session}', { params: { path: { session: prepared.session.session_id } } })
}

/**
 * Prepares song `fileId` (`itemId` of `server`) as the queue's next, under the entry key `key`;
 * replaces another one prepared. Nothing when it's already the one.
 */
export async function prepareNext(key: string, server: string, itemId: number, fileId: number | undefined) {
  if (slot?.key === key || preparing === key) return
  if (slot) release(slot)
  slot = null
  preparing = key
  try {
    const session =
      (await localSession(server, itemId)) ??
      (fileId == null ? null : await unwrap(api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: fileId } }, body: { capabilities: browserCapabilities(), start: 0 } })))
    if (!session || session.method !== 'direct' || preparing !== key) {
      // Only files played as they are are buffered ahead (a conversion starts with its player).
      if (session && session.session_id !== 'local') void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session: session.session_id } } })
      return
    }
    const element = new Audio()
    element.crossOrigin = 'anonymous'
    element.preload = 'auto'
    element.src = session.session_id === 'local' ? session.url : absolute(session.url, server)
    element.load()
    slot = { key, server, session, element }
  } catch {
    // Not prepared: the song starts as before when its turn comes.
  } finally {
    if (preparing === key) preparing = null
  }
}

/** The song prepared for entry `key`, if it's the one (it stays prepared until claimed or replaced). */
export const peekNextUp = (key: string): Prepared | null => (slot?.key === key ? slot : null)

/** Takes the prepared song for entry `key`: its player now owns its element and session. */
export function claimNextUp(key: string) {
  if (slot?.key === key) slot = null
}

/** Drops the prepared song (the queue changed or stopped). */
export function clearNextUp() {
  if (slot) release(slot)
  slot = null
  preparing = null
}
