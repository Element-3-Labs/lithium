import { BANDS, type Curve, curveFor, type Equalizer, isFlat, OFF, unwrap } from '@lithium/core'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { synced } from '@/lib/userSync'
import { appleMobile } from '@/lib/capabilities'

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

/** `level`: the volume, last: an element routed through Web Audio ignores its own `volume` in WebKit. */
type Chain = { preamp: GainNode; filters: BiquadFilterNode[]; level: GainNode }
let context: AudioContext | null = null
const chains = new WeakMap<HTMLMediaElement, Chain>()

/**
 * Resumes the audio context: browsers start it suspended, and WebKit interrupts it when the Mac
 * sleeps or the output changes. Routed music would then play in silence.
 */
export function wakeAudio() {
  if (context && context.state !== 'running' && context.state !== 'closed') void context.resume().catch(() => {})
}

/** Whether `element` goes through an equalizer (then native HLS is avoided: Safari gives Web Audio silence from it). */
export const attached = (element: HTMLMediaElement) => chains.has(element)

/**
 * Routes `element` through ten filters (once; it stays routed) and sets its curve, gliding over
 * 50 ms so a change doesn't click. A flat curve leaves an element that was never routed alone.
 */
export function applyCurve(element: HTMLMediaElement, curve: Curve) {
  let chain = chains.get(element)
  if (!chain) {
    if (isFlat(curve)) return
    if (typeof AudioContext === 'undefined' || appleMobile) return
    // Playing Safari's own HLS: routed, it would go silent. Its next song gets the curve.
    if (element.currentSrc.includes('.m3u8')) return
    if (!context) {
      context = new AudioContext()
      // Interrupted (sleep, another output): back as soon as the system lets it; when it refuses,
      // the state doesn't change, so this doesn't loop.
      context.addEventListener('statechange', wakeAudio)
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
      return filter
    })
    source.connect(preamp)
    const level = context.createGain()
    level.gain.value = element.muted ? 0 : element.volume
    element.volume = 1
    filters.reduce<AudioNode>((from, to) => (from.connect(to), to), preamp).connect(level)
    level.connect(context.destination)
    chain = { preamp, filters, level }
    chains.set(element, chain)
    wakeAudio()
  }
  const now = context!.currentTime
  chain.preamp.gain.setTargetAtTime(10 ** (curve.preamp / 20), now, 0.015)
  chain.filters.forEach((filter, i) => filter.gain.setTargetAtTime(curve.bands[i] ?? 0, now, 0.015))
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
