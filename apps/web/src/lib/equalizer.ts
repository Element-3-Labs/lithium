import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'

export type Equalizer = Schemas['Equalizer']
/** Ten gains (dB) and a preamp. */
export type Curve = { bands: number[]; preamp: number }

/** The bands' centre frequencies (Hz): a classic ten-band graphic equalizer. */
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
/** Gains, in dB, either way (the server checks the same). */
export const MAX_GAIN = 12

/** The built-in presets (the server knows their ids). Each preamp keeps the loudest band from clipping. */
export const PRESETS: { id: string; name: string; bands: number[]; preamp: number; genres?: string[] }[] = [
  { id: 'flat', name: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 },
  // A genre preset names the styles it stands for (whole words): with "Use the genre presets", songs of them play with it.
  { id: 'rock', name: 'Rock', bands: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5], preamp: -4, genres: ['rock', 'metal', 'punk', 'grunge'] },
  { id: 'pop', name: 'Pop', bands: [-1, 1, 3, 4, 3, 1, 0, -1, -1, -1], preamp: -3, genres: ['pop'] },
  { id: 'dance', name: 'Dance', bands: [6, 5, 3, 0, 0, -1, 0, 2, 3, 3], preamp: -5, genres: ['dance', 'disco'] },
  { id: 'electronic', name: 'Electronic', bands: [5, 4, 1, 0, -2, 1, 1, 2, 4, 5], preamp: -4, genres: ['electronic', 'electro', 'house', 'techno', 'trance', 'edm', 'drum and bass', 'dubstep'] },
  { id: 'hip-hop', name: 'Hip-hop', bands: [6, 5, 2, 3, -1, -1, 1, 0, 2, 3], preamp: -5, genres: ['hip hop', 'rap', 'trap'] },
  { id: 'rnb', name: 'R&B', bands: [3, 6, 5, 1, -2, -1, 2, 2, 3, 3], preamp: -5, genres: ['r&b', 'rnb', 'soul', 'funk'] },
  { id: 'jazz', name: 'Jazz', bands: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3], preamp: -2, genres: ['jazz', 'swing', 'bebop'] },
  { id: 'classical', name: 'Classical', bands: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4], preamp: -3, genres: ['classical', 'orchestral', 'baroque', 'opera', 'symphony'] },
  { id: 'acoustic', name: 'Acoustic', bands: [4, 3, 2, 1, 1, 1, 2, 3, 2, 2], preamp: -3, genres: ['acoustic', 'folk', 'singer-songwriter', 'country'] },
  { id: 'vocal', name: 'Vocal', bands: [-2, -3, -2, 1, 4, 4, 3, 1, 0, -2], preamp: -3 },
  { id: 'bass-boost', name: 'Bass boost', bands: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0], preamp: -6 },
  { id: 'treble-boost', name: 'Treble boost', bands: [0, 0, 0, 0, 0, 1, 3, 5, 6, 7], preamp: -6 },
  { id: 'loudness', name: 'Loudness', bands: [6, 4, 1, 0, -1, 0, 0, 1, 4, 5], preamp: -5 },
]

export const FLAT: Curve = { bands: BANDS.map(() => 0), preamp: 0 }
export const OFF: Equalizer = { enabled: false, preset: 'flat', bands: FLAT.bands, preamp: 0, custom: [], styles: [], genre_presets: false }

/** A preset's curve by id: built-in, the person's own, or `custom` (their unsaved curve). */
export function presetCurve(eq: Equalizer, id: string): Curve {
  if (id === 'custom') return { bands: eq.bands, preamp: eq.preamp }
  return PRESETS.find((p) => p.id === id) ?? eq.custom?.find((p) => p.id === id) ?? FLAT
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}&]+/u).filter(Boolean)

/** Whether style `rule` names one of `genres`: the same genre, or its words within one ("rock" in "Hard Rock"). */
export function styleMatches(rule: string, genres: string[]): boolean {
  const wanted = words(rule)
  if (!wanted.length) return false
  return genres.some((genre) => {
    const have = words(genre)
    return have.some((_, i) => wanted.every((w, j) => have[i + j] === w))
  })
}

/** The built-in preset of a song's genres: its genres in order (the main one first), the first that names one. */
export function genrePreset(genres: string[]): string | undefined {
  for (const genre of genres) {
    const preset = PRESETS.find((p) => p.genres?.some((style) => styleMatches(style, [genre])))
    if (preset) return preset.id
  }
}

/** A preset's name: built-in, the person's own, or Custom (their unsaved curve). */
export function presetName(eq: Equalizer, id: string): string {
  if (id === 'custom') return 'Custom'
  return PRESETS.find((p) => p.id === id)?.name ?? eq.custom?.find((p) => p.id === id)?.name ?? 'Flat'
}

/** Which preset a track plays with, and why (shown on the music bar's song card). */
export type Choice = { id: string; name: string; why: 'off' | 'style' | 'genre' | 'all'; style?: string }

/**
 * The preset a track plays with: off is none; else the first of the person's styles that matches its
 * genres; else, with "Use the genre presets", its genre's built-in preset; else the preset for all music.
 */
export function equalizerChoice(eq: Equalizer, genres: string[]): Choice {
  const pick = (id: string, why: Choice['why'], style?: string): Choice => ({ id, name: presetName(eq, id), why, ...(style ? { style } : {}) })
  if (!eq.enabled) return pick('flat', 'off')
  const rule = eq.styles?.find((s) => styleMatches(s.genre, genres))
  if (rule) return pick(rule.preset, 'style', rule.genre)
  const genre = eq.genre_presets ? genrePreset(genres) : undefined
  return genre ? pick(genre, 'genre') : pick(eq.preset, 'all')
}

/** The curve a track plays with (see {@link equalizerChoice}); flat when off. */
export function curveFor(eq: Equalizer, genres: string[]): Curve {
  const choice = equalizerChoice(eq, genres)
  return choice.why === 'off' ? FLAT : presetCurve(eq, choice.id)
}

// ---------- each server's equalizer (the person's account there) ----------

/** By server key: what this person set there (off until loaded or set). */
export const equalizers = createStore<Record<string, Equalizer>>({})
const loading = new Set<string>()

/** Loads `server`'s equalizer once (a failure leaves it off). */
export function loadEqualizer(server: string) {
  if (loading.has(server) || equalizers.get()[server]) return
  loading.add(server)
  void unwrap(api(server).GET('/api/v1/me/equalizer'))
    .then((eq) => equalizers.set((all) => ({ ...all, [server]: eq })))
    .catch(() => loading.delete(server))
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

/** Resumes the audio context from a click or a key (browsers start it suspended). */
export function wakeAudio() {
  if (context?.state === 'suspended') void context.resume()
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
    if (curve.preamp === 0 && curve.bands.every((g) => g === 0)) return
    if (typeof AudioContext === 'undefined') return
    // Playing Safari's own HLS: routed, it would go silent. Its next song gets the curve.
    if (element.currentSrc.includes('.m3u8')) return
    context ??= new AudioContext()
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
