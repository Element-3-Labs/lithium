import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { giveAudio, takeAudio } from '@/lib/audioPool'
import { hold, release as letPlay } from '@/lib/onePlaying'
import { appleMobile, browserCapabilities } from '@/lib/capabilities'
import { localSession } from '@/lib/offline/player'
import { absolute, api } from '@/lib/servers'

type PlaybackSession = Schemas['PlaybackSession']

/** A song ready to play at once: its session started and its opening buffered in an element of its own. */
export type Prepared = { key: string; server: string; session: PlaybackSession; element: HTMLAudioElement }

/** Ready songs by queue entry key: the next one, and the one just left (for Previous). */
const ready = new Map<string, Prepared & { timer?: ReturnType<typeof setTimeout>; alive?: ReturnType<typeof setInterval> }>()
/** At most this many ready songs: the next and the previous, plus one being replaced. */
const MOST = 3
/** A song just left stays ready this long: within the server's idle time for its session. */
const KEPT_MS = 45_000
/** A ready song's session is touched this often, under the server's idle time (60 s): Safari buffers only its opening. */
const ALIVE_MS = 30_000
let preparing: string | null = null

/** Lets a ready song go: its element emptied, its session stopped. */
function release(key: string) {
  const prepared = ready.get(key)
  if (!prepared) return
  ready.delete(key)
  clearTimeout(prepared.timer)
  clearInterval(prepared.alive)
  letPlay(prepared.element)
  giveAudio(prepared.element)
  if (prepared.session.session_id !== 'local')
    void api(prepared.server).DELETE('/api/v1/playback/{session}', { params: { path: { session: prepared.session.session_id } } })
}

function keep(prepared: Prepared, forMs?: number) {
  release(prepared.key)
  // Paused and waiting: only the player that takes it may start it.
  hold(prepared.element)
  const url = prepared.session.session_id === 'local' ? null : prepared.element.src
  ready.set(prepared.key, {
    ...prepared,
    timer: forMs ? setTimeout(() => release(prepared.key), forMs) : undefined,
    alive: url ? setInterval(() => void fetch(url, { method: 'HEAD' }).catch(() => {}), ALIVE_MS) : undefined,
  })
  // Oldest first: the one before the last kept goes.
  while (ready.size > MOST) release(ready.keys().next().value!)
}

/** Prepares song `fileId` (`itemId` of `server`) for queue entry `key`, its volume leveling `gain` (dB) converted in where the device can't apply it (iPhone and iPad); nothing when it's already ready. */
export async function prepareNext(key: string, server: string, itemId: number, fileId: number | undefined, gain = 0) {
  if (ready.has(key) || preparing === key) return
  preparing = key
  try {
    const session =
      (await localSession(server, itemId)) ??
      (fileId == null ? null : await unwrap(api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: fileId } }, body: { capabilities: browserCapabilities(), start: 0, gain_db: appleMobile && gain ? gain : null } })))
    // A converted song is ready ahead too where the element plays HLS itself (iPhone and iPad).
    if (!session || !(session.method === 'direct' || appleMobile) || preparing !== key) {
      // Only files played as they are are buffered ahead (a conversion starts with its player).
      if (session && session.session_id !== 'local') void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session: session.session_id } } })
      return
    }
    const element = takeAudio()
    element.src = session.session_id === 'local' ? session.url : absolute(session.url, server)
    if (session.method !== 'direct') fromStart(element)
    element.load()
    keep({ key, server, session, element })
  } catch {
    // Not prepared: the song starts as before when its turn comes.
  } finally {
    if (preparing === key) preparing = null
  }
}

/**
 * Keeps the song just left ready for a while (its element and session, already loaded), so
 * Previous plays it at once. Only songs played as they are.
 */
export function keepPlayed(key: string, server: string, session: PlaybackSession, element: HTMLAudioElement) {
  if (session.method !== 'direct') return false
  element.pause()
  keep({ key, server, session, element }, KEPT_MS)
  return true
}

/** The ready song for entry `key`, if there is one (it stays ready until claimed or let go). */
export const peekNextUp = (key: string): Prepared | null => ready.get(key) ?? null

/** Takes the ready song for entry `key`: its player now owns its element and session. */
export function claimNextUp(key: string) {
  const prepared = ready.get(key)
  if (!prepared) return
  clearTimeout(prepared.timer)
  clearInterval(prepared.alive)
  ready.delete(key)
  letPlay(prepared.element)
}

/**
 * The song that just ended in `element` gives way to the ready song for `key`, which plays on in
 * that same element at once. iPhone and iPad, locked, let only the element already playing go on:
 * a new one would stay silent until the app is opened. True when it did (the ready song now
 * waits in `element` for its player).
 * shortcut: only a song ready ahead goes on in place (played as it is, or converted on iPhone and
 * iPad, whose element plays HLS itself); one not ready in time starts in an element of its own,
 * which a locked iPhone may keep silent. Reuse the element in MediaPlayer if that shows.
 */
export function continueIn(element: HTMLAudioElement, key: string): boolean {
  const prepared = ready.get(key)
  if (!prepared || prepared.element === element) return false
  const src = prepared.element.src
  letPlay(prepared.element)
  giveAudio(prepared.element)
  ready.set(key, { ...prepared, element })
  element.src = src
  if (src.includes('.m3u8')) fromStart(element)
  // Safari on iPhone: a src swapped after `ended` needs its own load, or it says it plays in silence.
  element.load()
  void element.play().catch(() => {})
  unstick(element, src)
  return true
}

/**
 * Safari's own HLS joins a playlist still being converted like a live stream, near its end (a
 * song then starts some 10 s in), whatever its EXT-X-START says: back to the start once loaded.
 */
export function fromStart(element: HTMLMediaElement) {
  const src = element.src
  element.addEventListener('loadedmetadata', () => element.src === src && element.currentTime > 0.5 && (element.currentTime = 0), { once: true })
}

/** How long a song swapped in may sit at its start while said to play before it's started again. */
const STUCK_MS = 2500

/**
 * The cure for a swap Safari still won't play (playing, silent, its time stuck at 0): a pause and a
 * play, as pressing them does. Once, and only while that song is still the element's.
 */
export function unstick(element: HTMLMediaElement, src: string, after = STUCK_MS) {
  setTimeout(() => {
    if (element.src !== src || element.paused || element.currentTime > 0.2) return
    element.pause()
    void element.play().catch(() => {})
  }, after)
}

/** Lets every ready song go (the queue stopped). */
export function clearNextUp() {
  for (const key of [...ready.keys()]) release(key)
  preparing = null
}
