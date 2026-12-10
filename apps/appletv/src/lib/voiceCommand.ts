import { type HereAction, isQueueable } from '@lithium/core'

/**
 * The quick finder's side of a voice command (web lib/commandPalette.ts and CommandPalette.tsx),
 * without React Native so it can be checked: the verb said first, which titles can take it on this
 * TV, and the one the words clearly mean.
 */

/** Verbs that turn titles into commands ("play muse"), longest first (web `VERBS`). */
export const VERBS = ['start radio', 'play next', 'play', 'shuffle', 'queue', 'resume', 'watch', 'download', 'request', 'open'] as const
export type Verb = (typeof VERBS)[number]

/** `{ verb, rest }` when the text starts with a verb and a title, else null. */
export function parseVerb(text: string): { verb: Verb; rest: string } | null {
  const lower = text.trimStart().toLowerCase()
  for (const verb of VERBS) {
    if (lower.startsWith(`${verb} `)) {
      const rest = text.trimStart().slice(verb.length).trim()
      if (rest) return { verb, rest }
    }
  }
  return null
}

/** The web's labels of the commands verbs make ("Play Muse"). */
export const VERB_LABEL: Record<Verb, string> = { 'start radio': 'Start radio from', 'play next': 'Play next', play: 'Play', shuffle: 'Shuffle', queue: 'Add to queue', resume: 'Resume', watch: 'Watch', download: 'Download', request: 'Request', open: 'Open' }

const PLAYS = new Set(['movie', 'show', 'season', 'episode', 'video', 'artist', 'album', 'track', 'station', 'mix'])

/**
 * Whether a title of `kind` takes `verb` here, as its menu on this TV offers it: Play everywhere,
 * Shuffle on artists and albums, the queue for music and videos, Start radio from an artist, album or
 * song. No downloads on a TV.
 */
export function verbFits(verb: Verb, kind: string): boolean {
  switch (verb) {
    case 'play':
    case 'resume':
    case 'watch':
      return PLAYS.has(kind)
    case 'shuffle':
      return kind === 'artist' || kind === 'album'
    case 'start radio':
      return kind === 'artist' || kind === 'album' || kind === 'track'
    case 'queue':
    case 'play next':
      return isQueueable(kind)
    default:
      return false
  }
}

/** Commands a verb makes from what's found, at most (web `PER_GROUP`). */
const PER_GROUP = 5

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * The hit spoken words clearly mean (web `clearMatch`): with a verb ("play muse"), the only title
 * that can take it or the one named exactly; else the title named exactly. Null: let the person choose.
 */
export function clearMatch(hits: { title: string; kind: string }[], searched: string, verb: Verb | null): number | null {
  const wanted = plain(searched)
  if (verb && verb !== 'request' && verb !== 'open') {
    const fit = hits.flatMap((hit, i) => (verbFits(verb, hit.kind) ? [{ hit, i }] : [])).slice(0, PER_GROUP)
    if (fit.length === 1) return fit[0]!.i
    return fit.find(({ hit }) => plain(`${VERB_LABEL[verb]} ${hit.title}`).endsWith(` ${wanted}`))?.i ?? null
  }
  const i = hits.findIndex((hit) => plain(hit.title) === wanted)
  return i >= 0 ? i : null
}

/** "Nothing here to …" for a command said alone where nothing on screen takes it (web `actHere`). */
export const nothingHere = (action: HereAction) =>
  `Nothing here to ${action === 'watched' ? 'mark watched' : action === 'favorite' ? 'add to Favorites' : action === 'later' ? 'save for later' : action}`

/**
 * Whether the field's words came by dictation (holding Siri): several characters at once, where
 * typing on the keyboard adds one at a time. Dictated words act on their own.
 */
export const dictated = (before: string, after: string) => after.trim().length > 0 && after.length - before.length > 1
