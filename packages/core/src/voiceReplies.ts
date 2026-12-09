/** What voice commands say back, in the languages they understand (English, French). */
export type ReplyKey =
  | 'paused' | 'next' | 'previous' | 'nothing-after' | 'nothing-before' | 'stopped'
  | 'repeat-all' | 'repeat-one' | 'repeat-off' | 'louder' | 'softer' | 'muted' | 'nothing-playing'
  | 'playing' | 'queue-shuffled' | 'nothing-to-play' | 'nothing-to-shuffle' | 'nothing-here'
  | 'failed' | 'choose-one' | 'still-working' | 'done' | 'title'
  | 'play' | 'shuffle' | 'queue' | 'play-next' | 'resume' | 'watch' | 'download' | 'request' | 'open' | 'from-start' | 'watched' | 'favorite' | 'later' | 'radio'
export type Reply = { key: ReplyKey; subject?: string }

/** What's said aloud: only when nothing happened (or not yet), and why. What was done shows, unsaid. */
const ALOUD: ReadonlySet<ReplyKey> = new Set(['nothing-after', 'nothing-before', 'nothing-playing', 'nothing-to-play', 'nothing-to-shuffle', 'nothing-here', 'failed', 'choose-one', 'still-working'])
export const saidAloud = ({ key }: Reply) => ALOUD.has(key)

const of = (subject: string | undefined, text: string, withSubject: (s: string) => string) => (subject ? withSubject(subject) : text)

const TEXTS: Record<'en' | 'fr', Record<ReplyKey, (s?: string) => string>> = {
  en: {
    paused: () => 'Paused',
    next: () => 'Next song',
    previous: () => 'Previous song',
    'nothing-after': () => 'Nothing after this one',
    'nothing-before': () => 'Nothing before this one',
    stopped: () => 'Stopped',
    'repeat-all': () => 'Repeat all',
    'repeat-one': () => 'Repeat this song',
    'repeat-off': () => 'Repeat off',
    louder: () => 'Louder',
    softer: () => 'Softer',
    muted: () => 'Muted',
    'nothing-playing': () => 'Nothing playing',
    playing: () => 'Playing',
    'queue-shuffled': () => 'Queue shuffled',
    'nothing-to-play': () => 'Nothing to play here',
    'nothing-to-shuffle': () => 'Nothing to shuffle here',
    'nothing-here': () => 'Nothing here to do that',
    failed: () => 'That didn’t work',
    'choose-one': () => 'Choose one',
    'still-working': (s) => of(s, 'Still working on it', (x) => `Still working on “${x}”`),
    done: () => 'Done',
    title: (s) => s ?? '',
    play: (s) => of(s, 'Playing', (x) => `Playing ${x}`),
    shuffle: (s) => of(s, 'Shuffling', (x) => `Shuffling ${x}`),
    queue: (s) => of(s, 'Added to the queue', (x) => `${x} added to the queue`),
    'play-next': (s) => of(s, 'Playing next', (x) => `${x} plays next`),
    radio: (s) => of(s, 'Radio started', (x) => `Radio from ${x}`),
    resume: (s) => of(s, 'Resuming', (x) => `Resuming ${x}`),
    watch: (s) => of(s, 'Playing', (x) => `Playing ${x}`),
    download: (s) => of(s, 'Downloading', (x) => `Downloading ${x}`),
    request: (s) => of(s, 'Requested', (x) => `${x} requested`),
    open: (s) => of(s, 'Opened', (x) => x),
    'from-start': () => 'From the beginning',
    watched: () => 'Marked watched',
    favorite: () => 'Added to Favorites',
    later: () => 'Saved for later',
  },
  fr: {
    paused: () => 'En pause',
    next: () => 'Chanson suivante',
    previous: () => 'Chanson précédente',
    'nothing-after': () => 'Rien après celle-ci',
    'nothing-before': () => 'Rien avant celle-ci',
    stopped: () => 'Arrêté',
    'repeat-all': () => 'Tout répéter',
    'repeat-one': () => 'Répéter cette chanson',
    'repeat-off': () => 'Répétition désactivée',
    louder: () => 'Plus fort',
    softer: () => 'Moins fort',
    muted: () => 'Son coupé',
    'nothing-playing': () => 'Rien en lecture',
    playing: () => 'Lecture',
    'queue-shuffled': () => 'File mélangée',
    'nothing-to-play': () => 'Rien à lire ici',
    'nothing-to-shuffle': () => 'Rien à mélanger ici',
    'nothing-here': () => 'Rien à faire ici',
    failed: () => 'Ça n’a pas marché',
    'choose-one': () => 'Choisissez',
    'still-working': (s) => of(s, 'Toujours en cours', (x) => `Toujours en cours : ${x}`),
    done: () => 'C’est fait',
    title: (s) => s ?? '',
    play: (s) => of(s, 'Lecture', (x) => `Lecture de ${x}`),
    shuffle: (s) => of(s, 'Lecture aléatoire', (x) => `Lecture aléatoire de ${x}`),
    queue: (s) => of(s, 'Ajouté à la file', (x) => `${x} ajouté à la file`),
    'play-next': (s) => of(s, 'Lu ensuite', (x) => `${x} sera lu ensuite`),
    radio: (s) => of(s, 'Radio lancée', (x) => `Radio à partir de ${x}`),
    resume: (s) => of(s, 'Reprise', (x) => `Reprise de ${x}`),
    watch: (s) => of(s, 'Lecture', (x) => `Lecture de ${x}`),
    download: (s) => of(s, 'Téléchargement', (x) => `Téléchargement de ${x}`),
    request: (s) => of(s, 'Demandé', (x) => `${x} demandé`),
    open: (s) => of(s, 'Ouvert', (x) => x),
    'from-start': () => 'Depuis le début',
    watched: () => 'Marqué comme vu',
    favorite: () => 'Ajouté aux favoris',
    later: () => 'Gardé pour plus tard',
  },
}

/** A reply in the spoken language when there are replies in it (French), else English; with the language to say it in. */
export function reply(spoken: string | null | undefined, { key, subject }: Reply): { text: string; lang: string } {
  const french = !!spoken && /^fr\b/i.test(spoken)
  const lang = french || (!!spoken && /^en\b/i.test(spoken)) ? spoken! : 'en-US'
  return { text: TEXTS[french ? 'fr' : 'en'][key](subject), lang }
}
