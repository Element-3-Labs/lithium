import { type Beat, DRUMS_RATE, hearDrums, pickDrums } from '@lithium/core'
import { onReadySong } from '@/lib/nextUp'

/**
 * When each drum of the song in `element` falls, and how hard (core `drums.ts`), for "React to the music" on the caged logo:
 * the song is fetched whole (from memory when it was loaded ahead, see nextUp) and read here, at 8 kHz
 * and one channel: about a second, in another thread, once a song. Null when it can't be: a live station, a
 * converted song still streaming, one too long or too large to hold.
 */
/** Decoding takes the whole song's sound in memory for a moment: about 20 MB a minute. */
const LONGEST = 10 * 60
const LARGEST = 250 * 1024 * 1024
/** The last songs read, by address, oldest first: the one playing, the next and the previous. Playing on after a pause, or the player opened again, doesn't read them anew. */
const read = new Map<string, { drums: Promise<Beat | null>; stop: AbortController }>()
const KEPT = 3

export function songDrums(element: HTMLMediaElement): Promise<Beat | null> {
  const url = element.currentSrc || element.src
  if (!url || !(element.duration <= LONGEST) || url.includes('.m3u8')) return Promise.resolve(null)
  const known = read.get(url)
  read.delete(url)
  if (known) {
    read.set(url, known)
    return known.drums
  }
  const stop = new AbortController()
  const drums = readDrums(url, stop.signal).catch(() => {
    // Tried again the next time it plays.
    if (read.get(url)?.stop === stop) read.delete(url)
    return null
  })
  read.set(url, { drums, stop })
  for (const [old, { stop }] of read) if (read.size > KEPT) (stop.abort(), read.delete(old))
  return drums
}

/** Reads the songs waiting to play (nextUp) ahead, so their first drum counts too. Returns its end. */
export function readAhead(): () => void {
  return onReadySong((element) => {
    if (element.readyState) void songDrums(element)
    else element.addEventListener('loadedmetadata', () => void songDrums(element), { once: true })
  })
}

async function readDrums(url: string, signal: AbortSignal): Promise<Beat | null> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`${response.status}`)
  if (Number(response.headers.get('content-length')) > LARGEST) {
    void response.body?.cancel()
    return null
  }
  const sound = await new OfflineAudioContext(1, 1, DRUMS_RATE).decodeAudioData(await response.arrayBuffer())
  // Both sides: a drum may lean to one.
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, side) => sound.getChannelData(side))
  return aside(sides, signal).catch((failed: unknown) => {
    signal.throwIfAborted()
    if (failed !== NO_WORKER) throw failed
    return here(sides, signal)
  })
}

const NO_WORKER = new Error('no worker')
/** In a thread of its own, for the page to stay smooth. The apps loaded from files (Tizen, webOS) can't have one. */
function aside(sides: Float32Array[], signal: AbortSignal): Promise<Beat | null> {
  let worker: Worker
  try {
    worker = new Worker(new URL('./drumsWorker.ts', import.meta.url), { type: 'module' })
  } catch {
    return Promise.reject(NO_WORKER)
  }
  return new Promise<Beat | null>((done, fail) => {
    worker.onmessage = ({ data }: MessageEvent<Beat | null>) => done(data)
    worker.onerror = () => fail(NO_WORKER)
    signal.addEventListener('abort', () => fail(signal.reason as Error), { once: true })
    worker.postMessage(sides)
  }).finally(() => worker.terminate())
}

/** In the page, in slices that leave it free. */
async function here([samples, other]: Float32Array[], signal: AbortSignal): Promise<Beat | null> {
  other?.forEach((x, i) => (samples![i]! += x))
  const pause = async () => {
    await new Promise((done) => setTimeout(done))
    signal.throwIfAborted()
  }
  return pickDrums(await hearDrums(samples!, pause), pause)
}
