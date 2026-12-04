/**
 * Spoken words as Lithium understands them, in English and French: a player command ("pause",
 * "suivant"), or what to find, in the quick finder's words ("play muse" from "joue Muse").
 */

export type PlayerCommand = 'pause' | 'next' | 'previous' | 'stop'
/** A command said alone, about what's on screen: "play" on an artist's page plays the artist. */
export type HereAction = 'play' | 'shuffle' | 'start' | 'queue' | 'play next' | 'watched' | 'favorite' | 'later' | 'download'
export type Spoken = { kind: 'player'; command: PlayerCommand } | { kind: 'here'; action: HereAction } | { kind: 'find'; text: string }

/** Lowercase, without punctuation; words separated by one space. */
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
  ['next', ['next', 'skip', 'next song', 'next track', 'suivant', 'suivante', 'chanson suivante', 'morceau suivant']],
  ['previous', ['previous', 'back', 'go back', 'previous song', 'précédent', 'précédente', 'chanson précédente', 'morceau précédent']],
  ['stop', ['stop', 'arrête', 'arrêter', 'stoppe']],
]

/** Said alone, these act on what's on screen (else, for play and shuffle, on the music). */
const HERE: [HereAction, string[]][] = [
  ['play', ['play', 'play it', 'play this', 'resume', 'continue', 'lecture', 'joue', 'joue-le', 'joue ça', 'lance', 'lance-le', 'reprends', 'reprendre', 'continue la lecture', 'watch', 'regarde', 'écoute']],
  ['shuffle', ['shuffle', 'shuffle it', 'mélange', 'lecture aléatoire', 'aléatoire']],
  ['start', ['from the beginning', 'start over', 'restart', 'depuis le début', 'au début', 'recommence', 'du début']],
  ['queue', ['queue', 'queue it', 'add to queue', 'ajoute à la file', 'mets en file', 'à la file', 'ajoute']],
  ['play next', ['play next', 'next up', 'joue ensuite', 'ajoute à la suite', 'à la suite', 'ensuite']],
  ['watched', ['mark watched', 'mark as watched', 'watched', 'marque comme vu', 'marque vu', 'déjà vu', 'vu']],
  ['favorite', ['favorite', 'add to favorites', 'like', 'like it', 'love it', 'favori', 'ajoute aux favoris', "j'aime", 'aux favoris']],
  ['later', ['later', 'watch later', 'add to later', 'plus tard', 'à voir plus tard', 'pour plus tard']],
  ['download', ['download', 'download it', 'télécharge', 'télécharge-le', 'télécharger']],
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
  for (const [action, phrases] of HERE) if (phrases.includes(text)) return { kind: 'here', action }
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
export const COMMAND_WORDS: string[] = [...new Set([...PLAYER, ...HERE].flatMap(([, phrases]) => phrases).concat(VERBS.map(([spoken]) => spoken)))]
