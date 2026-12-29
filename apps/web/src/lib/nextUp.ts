import type { Schemas } from '@lithium/api-client'
import { type Curve, unwrap } from '@lithium/core'
import { giveAudio, takeAudio } from '@/lib/audioPool'
import { hold, release as letPlay } from '@/lib/onePlaying'
import { appleMobile, browserCapabilities } from '@/lib/capabilities'
import { nativeAudio } from '@/lib/nativeAudio'
import { localSession } from '@/lib/offline/player'
import { absolute, api } from '@/lib/servers'

type PlaybackSession = Schemas['PlaybackSession']

/** A song ready to play at once: its session started and its opening buffered in an element of its own. `curve`: the equalizer converted in. */
export type Prepared = { key: string; server: string; session: PlaybackSession; element: HTMLAudioElement; curve: Curve | null }

/** Ready songs by queue entry key: the next one, and the one just left (for Previous). */
const ready = new Map<string, Prepared & { timer?: ReturnType<typeof setTimeout>; alive?: ReturnType<typeof setInterval> }>()
const watchers = new Set<(element: HTMLAudioElement) => void>()
/** Gives `see` the element of each ready song, now and as they become so. Returns its end. */
export function onReadySong(see: (element: HTMLAudioElement) => void): () => void {
  watchers.add(see)
  for (const { element } of ready.values()) see(element)
  return () => void watchers.delete(see)
}
/** At most this many ready songs: the next and the previous, plus one being replaced. */
const MOST = 3
/** A song just left stays ready this long: within the server's idle time for its session. */
const KEPT_MS = 45_000
/** A ready song's session is touched this often, under the server's idle time (60 s): Safari buffers only its opening. */
const ALIVE_MS = 30_000
let preparing: string | null = null

/** Songs up to this size are held whole in memory, so a lost connection (a tunnel) doesn't stop them. */
const WHOLE_MAX = 50 * 1024 * 1024
/** The songs held whole, oldest first: only the last few (playing, next, previous) are kept. */
const wholes: string[] = []
const WHOLES_KEPT = 5

/**
 * Song `url` loaded whole into memory: its `blob:` URL, or null when too big, or when it couldn't be
 * loaded (it then streams as before). `size`: its size in bytes when known.
 */
export async function wholeSong(url: string, size?: number | null): Promise<string | null> {
  // The app plays from the server and loads far ahead itself: this page's memory means nothing to it.
  if (nativeAudio || (size != null && size > WHOLE_MAX)) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > WHOLE_MAX) {
      void response.body?.cancel()
      return null
    }
    const blob = URL.createObjectURL(await response.blob())
    wholes.push(blob)
    while (wholes.length > WHOLES_KEPT) URL.revokeObjectURL(wholes.shift()!)
    return blob
  } catch {
    return null
  }
}

/**
 * A converted song (HLS: an init part, then fMP4 fragments) loaded whole into memory as one MP4 file:
 * its parts put end to end are one. Its `blob:` URL, or null (too big, or not loaded: it streams).
 */
export async function wholeConverted(url: string): Promise<string | null> {
  try {
    // The server's own origin gives relative URLs: parts resolve against an absolute one.
    const master = new URL(url, location.href).href
    const text = async (url: string) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
      if (!response.ok) throw new Error(`${response.status}`)
      return response.text()
    }
    const lines = (playlist: string) => playlist.split('\n').map((l) => l.trim())
    // A song's session URL is its media playlist; a master one lists it first.
    const first = lines(await text(master))
    const variant = first.some((l) => l.startsWith('#EXT-X-STREAM-INF')) ? first.find((l) => l && !l.startsWith('#')) : null
    const media = variant ? new URL(variant, master).href : master
    const playlist = variant ? lines(await text(media)) : first
    // A playlist still growing (no end) isn't the whole song.
    if (!playlist.includes('#EXT-X-ENDLIST')) return null
    const init = playlist.map((l) => /^#EXT-X-MAP:URI="([^"]+)"/.exec(l)?.[1]).find(Boolean)
    const parts = [...(init ? [init] : []), ...playlist.filter((l) => l && !l.startsWith('#'))].map((u) => new URL(u, media).href)
    const blobs: Blob[] = []
    let size = 0
    for (const part of parts) {
      const response = await fetch(part, { signal: AbortSignal.timeout(60_000) })
      if (!response.ok) return null
      const blob = await response.blob()
      size += blob.size
      if (size > WHOLE_MAX) return null
      blobs.push(blob)
    }
    const blob = URL.createObjectURL(new Blob(blobs, { type: 'audio/mp4' }))
    wholes.push(blob)
    while (wholes.length > WHOLES_KEPT) URL.revokeObjectURL(wholes.shift()!)
    return blob
  } catch {
    return null
  }
}

/** Whether `src` is a song held whole in memory (it plays without the server). */
export const heldWhole = (src: string | undefined) => !!src && wholes.includes(src)

/** Stops a session on the server: a failed request (a dropped connection) is left to the server's idle limit. */
const stopSession = (server: string, session: string) => void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session } } }).catch(() => {})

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
    stopSession(prepared.server, prepared.session.session_id)
}

function keep(prepared: Prepared, forMs?: number) {
  release(prepared.key)
  // Paused and waiting: only the player that takes it may start it.
  hold(prepared.element)
  // Its session, kept alive (the element may hold the song whole, in memory).
  const url = prepared.session.session_id === 'local' ? null : absolute(prepared.session.url, prepared.server)
  ready.set(prepared.key, {
    ...prepared,
    timer: forMs ? setTimeout(() => release(prepared.key), forMs) : undefined,
    alive: url ? setInterval(() => void fetch(url, { method: 'HEAD' }).catch(() => {}), ALIVE_MS) : undefined,
  })
  for (const see of watchers) see(prepared.element)
  // Oldest first: the one before the last kept goes.
  while (ready.size > MOST) release(ready.keys().next().value!)
}

/** Prepares song `fileId` (`itemId` of `server`) for queue entry `key`, its volume leveling `gain` (dB) and equalizer `curve` converted in where the device can't apply them (iPhone and iPad); nothing when it's already ready with that curve. */
export async function prepareNext(key: string, server: string, itemId: number, fileId: number | undefined, gain = 0, curve: Curve | null = null) {
  const turn = key + JSON.stringify(curve)
  const held = ready.get(key)
  if ((held && JSON.stringify(held.curve) === JSON.stringify(curve)) || preparing === turn) return
  preparing = turn
  try {
    const session =
      (await localSession(server, itemId)) ??
      (fileId == null ? null : await unwrap(api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: fileId } }, body: { capabilities: browserCapabilities(), start: 0, gain_db: appleMobile && gain ? gain : null, equalizer: curve } })))
    if (!session || preparing !== turn) {
      if (session && session.session_id !== 'local') stopSession(server, session.session_id)
      return
    }
    const url = session.session_id === 'local' ? session.url : absolute(session.url, server)
    // Loaded whole ahead, so it starts and plays even if the connection drops by then: the file as it
    // is, or the converted one in one piece (iPhone and iPad play a conversion’s HLS themselves); a
    // second try on a flaky link.
    const whole = session.session_id === 'local' ? null : session.method === 'direct' ? ((await wholeSong(url)) ?? (await wholeSong(url))) : appleMobile ? null : ((await wholeConverted(url)) ?? (await wholeConverted(url)))
    // A conversion not held whole starts with its player (hls.js), except where the element plays HLS.
    if (session.method !== 'direct' && !whole && !appleMobile) {
      if (session.session_id !== 'local') stopSession(server, session.session_id)
      return
    }
    const element = takeAudio()
    if (preparing !== turn) {
      giveAudio(element)
      if (session.session_id !== 'local') stopSession(server, session.session_id)
      return
    }
    element.src = whole ?? url
    if (session.method !== 'direct' && !whole) fromStart(element)
    element.load()
    keep({ key, server, session, element, curve })
  } catch {
    // Not prepared: the song starts as before when its turn comes.
  } finally {
    if (preparing === turn) preparing = null
  }
}

/**
 * Keeps the song just left ready for a while (its element and session, already loaded), so
 * Previous plays it at once. Only songs played as they are.
 */
export function keepPlayed(key: string, server: string, session: PlaybackSession, element: HTMLAudioElement) {
  if (session.method !== 'direct') return false
  element.pause()
  keep({ key, server, session, element, curve: null }, KEPT_MS)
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
