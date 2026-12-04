/**
 * Spoken words as Lithium understands them, in English and French: a player command ("pause",
 * "suivant"), or what to find, in the quick finder's words ("play muse" from "joue Muse").
 */

export type PlayerCommand = 'pause' | 'resume' | 'next' | 'previous' | 'stop' | 'shuffle'
export type Spoken = { kind: 'player'; command: PlayerCommand } | { kind: 'find'; text: string }

/** Lowercase, without punctuation or accents' casing quirks; words separated by one space. */
const normal = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.,!?;:«»"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Said alone, these drive the player. */
const PLAYER: [PlayerCommand, string[]][] = [
  ['pause', ['pause', 'stop playing', 'mets en pause', 'mets pause']],
  ['resume', ['play', 'resume', 'continue', 'lecture', 'reprends', 'reprendre', 'joue', 'continue la lecture']],
  ['next', ['next', 'skip', 'next song', 'next track', 'suivant', 'suivante', 'chanson suivante', 'morceau suivant']],
  ['previous', ['previous', 'back', 'go back', 'previous song', 'précédent', 'précédente', 'chanson précédente', 'morceau précédent']],
  ['stop', ['stop', 'arrête', 'arrêter', 'stoppe']],
  ['shuffle', ['shuffle', 'mélange', 'lecture aléatoire', 'aléatoire']],
]

/** Spoken verbs (longest first) and the finder's verb for each. */
const VERBS: [string, string][] = [
  ['ajoute à la suite', 'play next'],
  ['joue ensuite', 'play next'],
  ['play next', 'play next'],
  ['mets en file', 'queue'],
  ['ajoute à la file', 'queue'],
  ['add to queue', 'queue'],
  ['queue', 'queue'],
  ['ajoute', 'queue'],
  ['shuffle', 'shuffle'],
  ['mélange', 'shuffle'],
  ['lecture aléatoire de', 'shuffle'],
  ['resume', 'resume'],
  ['reprends', 'resume'],
  ['watch', 'watch'],
  ['regarde', 'watch'],
  ['play', 'play'],
  ['listen to', 'play'],
  ['joue', 'play'],
  ['lance', 'play'],
  ['mets', 'play'],
  ['écoute', 'play'],
  ['open', 'open'],
  ['go to', 'open'],
  ['show', 'open'],
  ['ouvre', 'open'],
  ['va à', 'open'],
  ['va sur', 'open'],
  ['affiche', 'open'],
  ['download', 'download'],
  ['télécharge', 'download'],
  ['request', 'request'],
  ['demande', 'request'],
]

/** Politeness and fillers around the command, dropped. */
const FILLERS = [/^(hey lithium|lithium|ok|okay|please|can you|could you|peux-tu|tu peux|est-ce que tu peux|s'il te plaît|s'il vous plaît)\s+/, /\s+(please|s'il te plaît|s'il vous plaît|merci)$/]
/** Articles after a verb ("joue la playlist Road trip", "play the album Heat"). */
const ARTICLES = /^(?:(?:the|a|some|le|la|les|du|de la|des|un|une)\s+|l')/
const NOUNS = /^(song|songs|track|album|artist|playlist|movie|film|show|series|chanson|chansons|morceau|morceaux|artiste|série|émission)\s+/

export function interpret(said: string): Spoken {
  let text = normal(said)
  for (let changed = true; changed; ) {
    const before = text
    for (const filler of FILLERS) text = text.replace(filler, '')
    changed = text !== before
  }
  for (const [command, phrases] of PLAYER) if (phrases.includes(text)) return { kind: 'player', command }
  for (const [spoken, verb] of VERBS) {
    if (text.startsWith(`${spoken} `)) {
      let rest = text.slice(spoken.length).trim()
      for (let i = 0; i < 2; i++) rest = rest.replace(ARTICLES, '').replace(NOUNS, '')
      if (rest) return { kind: 'find', text: `${verb} ${rest}` }
    }
  }
  return { kind: 'find', text: text.replace(ARTICLES, '') }
}

/** The command words, to tell a recognizer what to expect ("Play" rather than "No"). */
export const COMMAND_WORDS: string[] = [...new Set([...PLAYER.flatMap(([, phrases]) => phrases), ...VERBS.map(([spoken]) => spoken)])]
