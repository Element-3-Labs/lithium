/**
 * Spoken words as Lithium understands them, in English and French: a player command ("pause",
 * "suivant"), or what to find, in the quick finder's words ("play muse" from "joue Muse").
 */

export type PlayerCommand = 'pause' | 'next' | 'previous' | 'stop' | 'repeat-all' | 'repeat-one' | 'repeat-off' | 'louder' | 'softer' | 'mute'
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
  ['pause', ['pause', 'stop playing', 'hold on', 'wait', 'mets en pause', 'mets pause', 'attends', 'pause la musique', 'mets la musique en pause', 'mets ça en pause', 'mets-la en pause', 'mets-le en pause']],
  ['next', ['next', 'skip', 'skip it', 'next one', 'next song', 'next track', 'forward', 'suivant', 'suivante', 'la suivante', 'chanson suivante', 'morceau suivant', 'passe', 'zappe', 'change de chanson']],
  ['previous', ['previous', 'back', 'go back', 'last song', 'previous song', 'before', 'précédent', 'précédente', 'la précédente', 'chanson précédente', 'morceau précédent', 'reviens', 'retour', 'recule']],
  ['stop', ['stop', 'turn it off', 'arrête', 'arrêter', 'stoppe', 'coupe']],
  ['repeat-all', ['repeat', 'loop', 'repeat all', 'répète', 'en boucle', 'boucle', 'répète tout']],
  ['repeat-one', ['repeat one', 'repeat this song', 'repeat song', 'loop this song', 'répète ce morceau', 'répète la chanson', 'répète ce titre']],
  ['repeat-off', ['no repeat', 'stop repeating', 'repeat off', 'pas de répétition', 'arrête la boucle', 'plus de boucle', 'sans boucle']],
  ['louder', ['louder', 'turn it up', 'volume up', 'more volume', 'plus fort', 'monte le son', 'monte le volume', 'augmente le volume']],
  ['softer', ['quieter', 'softer', 'turn it down', 'volume down', 'less volume', 'moins fort', 'baisse le son', 'baisse le volume', 'diminue le volume']],
  ['mute', ['mute', 'silence', 'coupe le son', 'muet', 'sourdine']],
]

/** Said alone, these act on what's on screen (else, for play and shuffle, on the music). */
const HERE: [HereAction, string[]][] = [
  ['play', ['play', 'play it', 'play this', 'start', 'go', 'put it on', 'launch', 'resume', 'continue', 'lecture', 'joue', 'joue-le', 'joue ça', 'lance', 'lance-le', 'démarre', 'vas-y', 'mets', 'mets-le', 'reprends', 'reprendre', 'continue la lecture', 'watch', 'regarde', 'écoute']],
  ['shuffle', ['shuffle', 'shuffle it', 'random', 'randomly', 'randomize', 'shuffle play', 'mix', 'mélange', 'mélange tout', 'lecture aléatoire', 'aléatoire', 'au hasard', 'en aléatoire', 'mode aléatoire']],
  ['start', ['from the beginning', 'start over', 'restart', 'depuis le début', 'au début', 'recommence', 'du début']],
  ['queue', ['queue', 'queue it', 'add to queue', 'add it', 'ajoute à la file', 'mets en file', 'à la file', 'ajoute', 'ajoute-le']],
  ['play next', ['play next', 'next up', 'play it next', 'joue ensuite', 'ajoute à la suite', 'à la suite', 'ensuite']],
  ['watched', ['mark watched', 'mark as watched', 'watched', 'marque comme vu', 'marque vu', 'déjà vu', 'vu']],
  ['favorite', ['favorite', 'add to favorites', 'like', 'like it', 'love it', 'favori', 'ajoute aux favoris', "j'aime", 'aux favoris']],
  ['later', ['later', 'watch later', 'add to later', 'plus tard', 'à voir plus tard', 'pour plus tard']],
  ['download', ['download', 'download it', 'télécharge', 'télécharge-le', 'télécharger']],
]

/** Spoken verbs (longest first) and the finder's verb for each. */
const VERBS: [string, string][] = [
  ['start a radio from', 'start radio'],
  ['start radio from', 'start radio'],
  ['start a radio of', 'start radio'],
  ['start radio', 'start radio'],
  ['radio from', 'start radio'],
  ['lance une radio de', 'start radio'],
  ['lance la radio de', 'start radio'],
  ['radio de', 'start radio'],
  ['ajoute à la suite', 'play next'],
  ['joue ensuite', 'play next'],
  ['play next', 'play next'],
  ['after this', 'play next'],
  ['ensuite', 'play next'],
  ['mets en file', 'queue'],
  ['ajoute à la file', 'queue'],
  ['add to queue', 'queue'],
  ['queue', 'queue'],
  ['add', 'queue'],
  ['ajoute', 'queue'],
  ['shuffle', 'shuffle'],
  ['random', 'shuffle'],
  ['shuffle play', 'shuffle'],
  ['mélange', 'shuffle'],
  ['lecture aléatoire de', 'shuffle'],
  ['au hasard', 'shuffle'],
  ['resume', 'resume'],
  ['reprends', 'resume'],
  ['watch', 'watch'],
  ['regarde', 'watch'],
  ['play', 'play'],
  ['put on', 'play'],
  ['start', 'play'],
  ['listen to', 'play'],
  ['joue', 'play'],
  ['lance', 'play'],
  ['démarre', 'play'],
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

/** What a command said alone is about, dropped ("pause the music" is "pause"). */
const OBJECTS = /\s+(the music|the song|this song|this track|it|this|that|la musique|la chanson|ce morceau|cette chanson|ça)$/
/** A way of playing said after the title ("mets Daft Punk en aléatoire"), and the verb it means. */
const AFTER: [RegExp, string][] = [
  [/\s+(en aléatoire|au hasard|in random|on shuffle|shuffled|randomly)$/, 'shuffle'],
  [/\s+(après|ensuite|next)$/, 'play next'],
]

const alone = (text: string): Spoken | null => {
  for (const [command, phrases] of PLAYER) if (phrases.includes(text)) return { kind: 'player', command }
  for (const [action, phrases] of HERE) if (phrases.includes(text)) return { kind: 'here', action }
  return null
}

export function interpret(said: string): Spoken {
  let text = normal(said)
  for (let changed = true; changed; ) {
    const before = text
    for (const filler of FILLERS) text = text.replace(filler, '')
    changed = text !== before
  }
  const command = alone(text) ?? alone(text.replace(OBJECTS, ''))
  if (command) return command
  for (const [spoken, verb] of VERBS) {
    if (text.startsWith(`${spoken} `)) {
      let rest = text.slice(spoken.length).trim()
      let how = verb
      // "mets X en aléatoire": the way said last wins over the first verb.
      for (const [suffix, means] of AFTER) {
        if (suffix.test(rest)) {
          rest = rest.replace(suffix, '')
          how = means
        }
      }
      for (let i = 0; i < 2; i++) rest = rest.replace(ARTICLES, '').replace(NOUNS, '')
      if (rest) return { kind: 'find', text: `${how} ${rest}` }
    }
  }
  // "Daft Punk en aléatoire", without a verb first.
  for (const [suffix, means] of AFTER) {
    if (suffix.test(text)) {
      const rest = text.replace(suffix, '').replace(ARTICLES, '')
      if (rest) return { kind: 'find', text: `${means} ${rest}` }
    }
  }
  return { kind: 'find', text: text.replace(ARTICLES, '') }
}

/** The command words, to tell a recognizer what to expect ("Play" rather than "No"). */
export const COMMAND_WORDS: string[] = [...new Set([...PLAYER, ...HERE].flatMap(([, phrases]) => phrases).concat(VERBS.map(([spoken]) => spoken)))]
