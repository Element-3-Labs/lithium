import { BANDS, type Curve, curveFor, type Equalizer, isFlat, OFF, spectrumBands, unwrap } from '@lithium/core'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { synced } from '@/lib/userSync'
import { appleMobile } from '@/lib/capabilities'
import { somethingPlays } from '@/lib/onePlaying'
import platterWorklet from '@/lib/platterWorklet?worker&url'

// The presets and how a song's curve is chosen are shared with the Apple TV app.
export { BANDS, type Choice, type Curve, curveFor, type Equalizer, equalizerChoice, equalizerPicks, FLAT, genrePreset, MAX_GAIN, OFF, pickEqualizer, PRESETS, presetCurve, presetName, styleMatches, toggleEqualizer } from '@lithium/core'
// ---------- each server's equalizer (the person's account there) ----------

/** By server key: what this person set there (off until loaded or set). */
export const equalizers = createStore<Record<string, Equalizer>>({})
const loading = new Map<string, Promise<unknown>>()

/** Loads `server`'s equalizer once (a failure leaves it off); settled once it's known or can't be. */
export function loadEqualizer(server: string): Promise<unknown> {
  if (!loading.has(server)) fetchEqualizer(server)
  return loading.get(server)!
}
function fetchEqualizer(server: string) {
  loading.set(
    server,
    unwrap(api(server).GET('/api/v1/me/equalizer'))
      .then((eq) => equalizers.set((all) => ({ ...all, [server]: eq })))
      .catch(() => loading.delete(server)),
  )
}
// A sync round may have brought a newer one (set on another device or server).
synced.subscribe(() => [...loading.keys()].forEach(fetchEqualizer))

/**
 * The curve the server converts a song of `server` through, on an iPhone or iPad only: there Web Audio
 * stops when the screen locks. Null elsewhere, and when nothing changes the sound.
 */
export function serverCurve(server: string, song: { genres?: string[]; family_genres?: string[] }): Curve | null {
  if (!appleMobile) return null
  const { bands, preamp } = curveFor(equalizers.get()[server] ?? OFF, song.genres ?? [], song.family_genres ?? [])
  return isFlat({ bands, preamp }) ? null : { bands, preamp }
}

const saving = new Map<string, ReturnType<typeof setTimeout>>()
/** Sets `server`'s equalizer now (what plays follows) and saves it a moment later (sliders move a lot). */
export function setEqualizer(server: string, eq: Equalizer, onError?: (e: Error) => void) {
  equalizers.set((all) => ({ ...all, [server]: eq }))
  clearTimeout(saving.get(server))
  saving.set(
    server,
    // A style still being typed (no genre yet) isn't saved.
    setTimeout(() => void unwrap(api(server).PUT('/api/v1/me/equalizer', { body: { ...eq, styles: (eq.styles ?? []).filter((s) => s.genre.trim()) } })).catch((e: Error) => onError?.(e)), 400),
  )
}

// ---------- the audio graph ----------

/**
 * `level`: the volume, last: an element routed through Web Audio ignores its own `volume` in WebKit.
 * `bass`: a branch off the filters that only listens (the full player's cover), never heard.
 * `sound`: another, of all of it (the full player's spectrum).
 */
type Chain = { source: AudioNode; preamp: GainNode; filters: BiquadFilterNode[]; level: GainNode; bass?: AnalyserNode; sound?: AnalyserNode }
let context: AudioContext | null = null
const chains = new WeakMap<HTMLMediaElement, Chain>()

/**
 * Resumes the audio context: browsers start it suspended, and WebKit interrupts it when the Mac
 * sleeps or the output changes. Routed music would then play in silence.
 */
export function wakeAudio() {
  if (!context || context.state === 'closed') return
  resting = false
  if (context.state !== 'running') void context.resume().catch(() => {})
  restSoon()
}

/** How long nothing plays before the audio context rests: longer than the gap between two songs. */
const REST_MS = 5_000
let resting = false
let restTimer: ReturnType<typeof setTimeout> | undefined
/**
 * Suspends the audio context once nothing plays. macOS freezes the page of a hidden, silent window:
 * a context left running then loses WebKit's link to the speakers for good, and every song after it
 * is silent while the context still says `running` (nothing in the page can tell). The same goes for
 * any other context in the page: see `navSound`.
 */
function restSoon() {
  clearTimeout(restTimer)
  restTimer = setTimeout(() => {
    if (somethingPlays()) return restSoon()
    resting = true
    void context?.suspend().catch(() => {})
  }, REST_MS)
}

/** Whether `element` goes through an equalizer (then native HLS is avoided: Safari gives Web Audio silence from it). */
export const attached = (element: HTMLMediaElement) => chains.has(element)

/**
 * Routes `element` through ten flat filters (once; it stays routed), sounding as before. Null
 * where it can't be: no Web Audio, an iPhone or iPad (it stops when the screen locks), or Safari's
 * own HLS playing (routed, it would go silent).
 */
function route(element: HTMLMediaElement): Chain | null {
  const known = chains.get(element)
  if (known) return known
  if (typeof AudioContext === 'undefined' || appleMobile) return null
  if (element.currentSrc.includes('.m3u8')) return null
  if (!context) {
    context = new AudioContext()
    // Interrupted (sleep, another output): back as soon as the system lets it; when it refuses,
    // the state doesn't change, so this doesn't loop.
    context.addEventListener('statechange', () => !resting && context?.state !== 'running' && wakeAudio())
  }
  // Whatever starts it (a click, a media key, the next song), playing wakes the audio.
  element.addEventListener('play', wakeAudio)
  const source = context.createMediaElementSource(element)
  const preamp = context.createGain()
  const filters = BANDS.map((frequency, i) => {
    const filter = context!.createBiquadFilter()
    filter.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking'
    filter.frequency.value = frequency
    filter.Q.value = 1.41
    filter.gain.value = 0
    return filter
  })
  source.connect(preamp)
  const level = context.createGain()
  level.gain.value = element.muted ? 0 : element.volume
  element.volume = 1
  filters.reduce<AudioNode>((from, to) => (from.connect(to), to), preamp).connect(level)
  level.connect(context.destination)
  const chain: Chain = { source, preamp, filters, level }
  chains.set(element, chain)
  wakeAudio()
  return chain
}

/**
 * Sets `element`'s curve, gliding over 50 ms so a change doesn't click, routing it first. A flat
 * curve leaves an element that was never routed alone.
 */
export function applyCurve(element: HTMLMediaElement, curve: Curve) {
  if (!chains.has(element) && isFlat(curve)) return
  const chain = route(element)
  if (!chain) return
  const now = context!.currentTime
  chain.preamp.gain.setTargetAtTime(10 ** (curve.preamp / 20), now, 0.015)
  chain.filters.forEach((filter, i) => filter.gain.setTargetAtTime(curve.bands[i] ?? 0, now, 0.015))
}

/**
 * Starts listening to `element`'s bass for the full player's cover (routing it, flat, if the
 * equalizer hasn't). False where it can't be heard (see `route`). What plays doesn't change: the
 * branch ends in an analyser, not the speakers.
 */
export function listenBass(element: HTMLMediaElement): boolean {
  const chain = route(element)
  if (!chain) return false
  if (!chain.bass) {
    const lowpass = context!.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 150
    lowpass.Q.value = 0.7
    chain.bass = context!.createAnalyser()
    chain.bass.fftSize = 1024
    // Before the volume: turning it down doesn't calm the cover.
    chain.filters.at(-1)!.connect(lowpass)
    lowpass.connect(chain.bass)
  }
  return true
}

let platters: Promise<void> | null = null
const platterOf = new WeakMap<HTMLMediaElement, Promise<AudioWorkletNode | null>>()
/**
 * Puts a turntable's platter (`platter.ts`, which takes `seconds` to stop) right after `element`, once; it changes nothing until
 * asked to. Before the filters: they ring on after a pause, which would be heard as the song's. Null where it can't be: see `route`, and a browser without audio worklets (an old TV's, or a page over plain HTTP).
 */
export function addPlatter(element: HTMLMediaElement, seconds: number): Promise<AudioWorkletNode | null> {
  const known = platterOf.get(element)
  if (known) return known
  const chain = route(element)
  if (!chain || !context?.audioWorklet) return Promise.resolve(null)
  const audio = context
  const added = (async () => {
    await (platters ??= audio.audioWorklet.addModule(platterWorklet))
    const node = new AudioWorkletNode(audio, 'platter', { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { seconds } })
    // Silent until its own thread has made it: the song goes through it only then.
    await new Promise((ready) => (node.port.onmessage = ready))
    chain.source.connect(node).connect(chain.preamp)
    chain.source.disconnect(chain.preamp)
    return node
  })().catch(() => {
    // Not loaded (the server away): tried again the next time.
    platters = null
    platterOf.delete(element)
    return null
  })
  platterOf.set(element, added)
  return added
}

const samples = new Float32Array(1024)
/** The bass playing in `element` now (RMS, 0 to about 1); null when nothing listens to it. */
export function bassLevel(element: HTMLMediaElement): number | null {
  const bass = chains.get(element)?.bass
  if (!bass) return null
  bass.getFloatTimeDomainData(samples)
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return Math.sqrt(sum / samples.length)
}

/** Starts listening to all of `element`'s sound for the full player's spectrum, as `listenBass` does to its bass. */
export function listenSound(element: HTMLMediaElement): boolean {
  const chain = route(element)
  if (!chain) return false
  if (!chain.sound) {
    chain.sound = context!.createAnalyser()
    // Fine enough to tell the bass's bands apart; the line does its own smoothing.
    chain.sound.fftSize = 4096
    chain.sound.smoothingTimeConstant = 0
    chain.filters.at(-1)!.connect(chain.sound)
  }
  return true
}

const bins = new Float32Array(2048)
/** The bands of what plays in `element` now (core `spectrumBands`); null when nothing listens to it. */
export function soundBands(element: HTMLMediaElement): number[] | null {
  const sound = chains.get(element)?.sound
  if (!sound) return null
  sound.getFloatFrequencyData(bins)
  return spectrumBands(bins, sound.context.sampleRate)
}

/**
 * Sets the volume of an element routed through the equalizer (0 to 1), gliding so it doesn't
 * click. False when it isn't routed: then its own `volume` applies.
 */
export function setLevel(element: HTMLMediaElement, volume: number): boolean {
  const chain = chains.get(element)
  if (!chain || !context) return false
  chain.level.gain.setTargetAtTime(volume, context.currentTime, 0.03)
  return true
}

/** `element`'s volume (0 to 1): its chain's when routed, its own otherwise. */
export function volumeOf(element: HTMLMediaElement): number {
  const chain = chains.get(element)
  return chain ? chain.level.gain.value : element.volume
}

/** Sets `element`'s volume right away (a fade's steps): through its chain when routed, as WebKit ignores its own there. */
export function setVolume(element: HTMLMediaElement, volume: number) {
  const chain = chains.get(element)
  if (!chain) return void (element.volume = volume)
  chain.level.gain.value = volume
  element.volume = 1
}
