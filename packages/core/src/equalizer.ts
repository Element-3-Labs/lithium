import type { Schemas } from '@lithium/api-client'

/**
 * The music equalizer's presets, and which curve a song plays with (web lib/equalizer.ts, the Apple
 * TV app). The web applies it in Web Audio; an iPhone, an iPad and the Apple TV app send it with a song's
 * playback request, and the server applies it while converting (playback/command.rs), with the same filters.
 */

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

/** Whether `curve` changes nothing (then songs play as they are). */
export const isFlat = (curve: Curve) => curve.preamp === 0 && curve.bands.every((gain) => gain === 0)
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

/** Which preset a track plays with, and why (shown on the music bar's song card, and in "About this song"). */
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

/** One row of a car's equalizer list: `off`, `genres` (each song by its genre), or a preset's id. */
export type EqualizerPick = { id: string; title: string; subtitle?: string; current: boolean }

/** What a car offers for a song of these genres: Off, Genre presets and every preset, the one it plays with marked. */
export function equalizerPicks(eq: Equalizer, genres: string[], family: string[] = []): EqualizerPick[] {
  const choice = equalizerChoice(eq, genres, family)
  const presets = [...PRESETS, ...(eq.custom ?? []), ...(choice.id === 'custom' || eq.preset === 'custom' ? [{ id: 'custom', name: 'Custom' }] : [])]
  return [
    { id: 'off', title: 'Off', current: choice.why === 'off' },
    { id: 'genres', title: 'Genre presets', subtitle: choice.why === 'genre' ? `${choice.name} for this song` : 'Each song by its genre', current: choice.why === 'genre' },
    ...presets.map(({ id, name }) => {
      const current = choice.id === id && (choice.why === 'all' || choice.why === 'style')
      return { id, title: name, ...(current && choice.style ? { subtitle: `From your style “${choice.style}”` } : {}), current }
    }),
  ]
}

/**
 * `eq` after picking `id` from {@link equalizerPicks}. A preset is heard at once on the playing song:
 * when one of the person's styles decides its sound, that style takes the preset; else all music does
 * (the genre presets, which would win over it, turn off).
 */
export function pickEqualizer(eq: Equalizer, id: string, genres: string[], family: string[] = []): Equalizer {
  if (id === 'off') return { ...eq, enabled: false }
  if (id === 'genres') return { ...eq, enabled: true, genre_presets: true }
  const choice = equalizerChoice({ ...eq, enabled: true }, genres, family)
  if (choice.why === 'style') return { ...eq, enabled: true, styles: (eq.styles ?? []).map((s) => (s.genre === choice.style ? { ...s, preset: id } : s)) }
  return { ...eq, enabled: true, preset: id, genre_presets: false }
}

/** `eq` turned on or off with one button. Never set up, it comes on with the genre presets: flat, the button would do nothing. */
export const toggleEqualizer = (eq: Equalizer): Equalizer => ({ ...eq, enabled: !eq.enabled, genre_presets: eq.genre_presets || (!eq.enabled && eq.preset === 'flat' && !eq.styles?.length) })
