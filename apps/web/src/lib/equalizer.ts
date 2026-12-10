import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { synced } from '@/lib/userSync'
import { appleMobile } from '@/lib/capabilities'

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
  { id: 'rock', name: 'Rock', bands: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5], preamp: -4, genres: ['rock', 'metal', 'punk', 'grunge', 'alternative', 'indie', 'hardcore', 'emo', 'screamo', 'shoegaze', 'metalcore', 'deathcore', 'mathcore', 'djent', 'industrial', 'krautrock', 'rockabilly', 'psychobilly', 'stoner', 'doom', 'sludge', 'ska', 'britpop', 'post-punk', 'noise', 'progressive', 'psychedelic', 'surf', 'glam', 'thrash', 'nwobhm', 'aor', 'alternatif', 'indé', 'alternrock', 'hardrock', 'hardnheavy', 'crossover', 'gothic', 'deathrock', 'neue deutsche härte', 'ndh', 'madchester', 'merseybeat', 'c86', 'slowcore', 'grindcore', 'riot grrrl', 'emocore', 'electronicore', 'psychedelia'] },
  { id: 'pop', name: 'Pop', bands: [-1, 1, 3, 4, 3, 1, 0, -1, -1, -1], preamp: -3, genres: ['pop', 'synthpop', 'electropop', 'europop', 'dancepop', 'j-pop', 'k-pop', 'new wave', 'new romantic', 'ballad', 'schlager', 'chanson', 'variété', 'variete', 'cabaret', 'eurovision', 'adult contemporary', 'easy listening', 'soft', 'teen', 'boy band', 'girl group', 'oldies', 'musical', 'show tunes', 'christmas', 'holiday', 'children', 'kids', 'comédie musicale', 'french music', 'french', 'francophone', 'musica francese', 'neue deutsche welle', 'canción melódica', 'contemporary christian', 'religious'] },
  { id: 'dance', name: 'Dance', bands: [6, 5, 3, 0, 0, -1, 0, 2, 3, 3], preamp: -5, genres: ['dance', 'disco', 'eurodance', 'italo', 'hi-nrg', 'nrg', 'latin', 'reggaeton', 'salsa', 'merengue', 'bachata', 'cumbia', 'samba', 'dancehall', 'afrobeats', 'afrobeat', 'kuduro', 'zouk', 'party', 'club', 'amérique latine', 'freestyle', 'vallenato'] },
  { id: 'electronic', name: 'Electronic', bands: [5, 4, 1, 0, -2, 1, 1, 2, 4, 5], preamp: -4, genres: ['electronic', 'electronica', 'electro', 'indietronica', 'electroclash', 'house', 'techno', 'trance', 'psytrance', 'edm', 'drum and bass', 'drum n bass', 'dnb', 'jungle', 'dubstep', 'breakbeat', 'big beat', 'idm', 'synthwave', 'retrowave', 'vaporwave', 'chiptune', 'trip hop', 'trip-hop', 'downtempo', 'chillout', 'chill', 'lo-fi', 'lofi', 'glitch', 'ebm', 'hardstyle', 'gabber', 'uk garage', 'future bass', 'moombahton', 'french touch', 'nu-disco', 'nu disco', 'elettronica', 'électronique', 'futurepop', 'brostep', 'dark wave', 'darkwave', 'darksynth', 'horror synth', 'folktronica', 'breaks', 'breakcore', 'rave', 'new rave', 'leftfield', 'chillwave', 'illbient', 'deep tech', 'ethereal wave', 'ethereal'] },
  { id: 'hip-hop', name: 'Hip-hop', bands: [6, 5, 2, 3, -1, -1, 1, 0, 2, 3], preamp: -5, genres: ['hip hop', 'hiphop', 'rap', 'trap', 'grime', 'drill', 'crunk', 'reggae', 'dub', 'bass', 'phonk', 'g-funk', 'gangsta', 'horrorcore', 'rapcore', 'boom bap', 'conscious', 'turntablism', 'dirty south', 'bassline'] },
  { id: 'rnb', name: 'R&B', bands: [3, 6, 5, 1, -2, -1, 2, 2, 3, 3], preamp: -5, genres: ['r&b', 'rnb', 'rhythm and blues', 'soul', 'funk', 'motown', 'gospel', 'quiet storm', 'new jack swing', 'urban', 'contemporary r&b', 'neo soul', 'boogie', 'pbr&b'] },
  { id: 'jazz', name: 'Jazz', bands: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3], preamp: -2, genres: ['jazz', 'swing', 'bebop', 'blues', 'bossa nova', 'lounge', 'big band', 'fusion', 'smooth', 'ragtime', 'dixieland', 'exotica', 'cool', 'cabaret jazz', 'hard bop', 'post-bop'] },
  { id: 'classical', name: 'Classical', bands: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4], preamp: -3, genres: ['classical', 'neoclassical', 'orchestral', 'baroque', 'opera', 'symphony', 'symphonic', 'chamber', 'choral', 'choir', 'romantic', 'renaissance', 'medieval', 'minimalism', 'contemporary classical', 'modern classical', 'piano', 'soundtrack', 'score', 'film score', 'video game', 'game', 'ost', 'ambient', 'new age', 'meditation', 'relaxation', 'instrumental', 'post-rock', 'classique', 'experimental', 'avant-garde', 'free improvisation', 'field recording', 'composer', 'conductor', 'production music', 'space'] },
  { id: 'acoustic', name: 'Acoustic', bands: [4, 3, 2, 1, 1, 1, 2, 3, 2, 2], preamp: -3, genres: ['acoustic', 'folk', 'singer-songwriter', 'singer songwriter', 'country', 'bluegrass', 'americana', 'celtic', 'irish', 'world', 'traditional', 'world music', 'flamenco', 'fado', 'bossa', 'unplugged', 'western', 'cajun', 'zydeco', 'mpb', 'tango', 'polka', 'musiques du monde', 'worldbeat', 'acoustique', 'songwriter', 'singer'] },
  { id: 'vocal', name: 'Vocal', bands: [-2, -3, -2, 1, 4, 4, 3, 1, 0, -2], preamp: -3, genres: ['spoken word', 'spoken', 'comedy', 'humour', 'humor', 'parody', 'stand-up', 'audiobook', 'audio book', 'podcast', 'speech', 'poetry', 'a cappella', 'acapella', 'vocal', 'barbershop', 'doo-wop', 'doo wop', 'female vocals', 'close harmony', 'comédie', 'interview'] },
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

/** Where style `rule`'s words end within `genre` (the last match), or -1 when it doesn't name it. */
function matchEnd(rule: string[], genre: string[]): number {
  if (!rule.length) return -1
  for (let i = genre.length - rule.length; i >= 0; i--) if (rule.every((w, j) => genre[i + j] === w)) return i + rule.length
  return -1
}

/** Whether style `rule` names one of `genres`: the same genre, or its words within one ("rock" in "Hard Rock"). */
export function styleMatches(rule: string, genres: string[]): boolean {
  const wanted = words(rule)
  return genres.some((genre) => matchEnd(wanted, words(genre)) >= 0)
}

/**
 * The built-in preset of a song's genres: its genres in order (the main one first), the first that
 * names one. Within a genre the last word leads ("dance-pop" is pop, "progressive house" is house),
 * then the longer style ("drum and bass" over "bass").
 */
export function genrePreset(genres: string[]): string | undefined {
  for (const genre of genres) {
    const have = words(genre)
    let best: { id: string; end: number; size: number } | undefined
    for (const preset of PRESETS) {
      for (const style of preset.genres ?? []) {
        const rule = words(style)
        const end = matchEnd(rule, have)
        if (end > (best?.end ?? -1) || (end >= 0 && end === best?.end && rule.length > best.size)) best = { id: preset.id, end, size: rule.length }
      }
    }
    if (best) return best.id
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
 * genres; else, with "Use the genre presets", its genre's built-in preset; else the same with its
 * `family` genres (its album's, then its artist's: a "New Wave" song of a dance-pop artist); else the
 * preset for all music.
 */
export function equalizerChoice(eq: Equalizer, genres: string[], family: string[] = []): Choice {
  const pick = (id: string, why: Choice['why'], style?: string): Choice => ({ id, name: presetName(eq, id), why, ...(style ? { style } : {}) })
  if (!eq.enabled) return pick('flat', 'off')
  for (const names of [genres, family]) {
    const rule = eq.styles?.find((s) => styleMatches(s.genre, names))
    if (rule) return pick(rule.preset, 'style', rule.genre)
    const genre = eq.genre_presets ? genrePreset(names) : undefined
    if (genre) return pick(genre, 'genre')
  }
  return pick(eq.preset, 'all')
}

/** The curve a track plays with (see {@link equalizerChoice}); flat when off. */
export function curveFor(eq: Equalizer, genres: string[], family: string[] = []): Curve {
  const choice = equalizerChoice(eq, genres, family)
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
  fetchEqualizer(server)
}
function fetchEqualizer(server: string) {
  void unwrap(api(server).GET('/api/v1/me/equalizer'))
    .then((eq) => equalizers.set((all) => ({ ...all, [server]: eq })))
    .catch(() => loading.delete(server))
}
// A sync round may have brought a newer one (set on another device or server).
synced.subscribe(() => loading.forEach(fetchEqualizer))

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
    if (curve.preamp === 0 && curve.bands.every((g) => g === 0)) return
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
