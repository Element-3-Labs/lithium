import { type HereAction, interpret, type PlayerCommand, type Reply, reply, saidAloud } from '@lithium/core'
import { toast } from 'sonner'
import { paletteCommands, setPaletteOpen } from './commandPalette'
import { playerToggle, queue, resume, setRepeat, shuffleQueue, step, stop } from './queue'
import { shell } from './connection'
import { isDesktop } from './desktop'
import { createStore } from './store'
import { spokenLanguage } from './language'
import { speak } from './speak'

/**
 * Voice: hold ⌥ Space and speak, then release; or tap the mic button and speak (it acts once you stop). Player commands act at once; anything
 * else goes to the quick finder, which runs a clear match ("play Muse"); without one, the assistant answers (when there is one), else the finder shows the choices.
 */

/** Listening now, and what's heard so far (or last heard, for a moment after). */
/** Where a voice command is: being heard, being worked out (the words final, the command running), or done. */
export type VoiceState = { phase: 'listening' | 'working' | 'done'; heard: string; result?: string }
export const voice = createStore<VoiceState | null>(null)

let clearing: ReturnType<typeof setTimeout> | undefined
/**
 * The command is done: shows what happened ("Playing Daft Punk"), then the pill goes. Only a
 * command that couldn't act ("Nothing playing") says `spoken` aloud, in the spoken language.
 */
export function voiceDone(result: string, spoken?: Reply) {
  // An agent's command shows its result but never talks.
  if (spoken && !quiet && saidAloud(spoken)) speak(reply(spokenLanguage(), spoken))
  quiet = false
  clearTimeout(clearing)
  voice.set((now) => ({ phase: 'done', heard: now?.heard ?? '', result }))
  clearing = setTimeout(() => voice.set(null), 2500)
}
/** Words for the quick finder to take (with when, so the same words twice still count). */
export const spoken = createStore<{ text: string; at: number } | null>(null)

/** Brings the app forward (the desktop app, when it's behind other apps); nothing elsewhere. */
let forward: () => void = () => {}
export const setBringForward = (next: () => void) => (forward = next)
export const bringForward = () => forward()

/** A way to turn speech into words on this device. */
export type Recognizer = { start(onHeard: (text: string) => void, options?: { hints?: string[] }): { stop(): Promise<string>; cancel(): void } }

type BrowserRecognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

/** The browser's speech recognition (Chrome, Safari), when it has one; not in the desktop or Android app, whose web views have unreliable ones (they bring their own). */
function browserRecognizer(): Recognizer | null {
  if (isDesktop || shell()?.platform === 'android') return null
  const Recognition = (window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => BrowserRecognition }).webkitSpeechRecognition
  if (!Recognition) return null
  return {
    start(onHeard) {
      const recognition = new Recognition()
      recognition.lang = spokenLanguage()
      recognition.interimResults = true
      recognition.continuous = true
      let text = ''
      const ended = new Promise<void>((resolve) => {
        recognition.onend = () => resolve()
        recognition.onerror = () => resolve()
      })
      recognition.onresult = (event) => {
        text = Array.from(event.results, (result) => result[0]?.transcript ?? '').join(' ').trim()
        onHeard(text)
      }
      recognition.start()
      return {
        async stop() {
          recognition.stop()
          await Promise.race([ended, new Promise((r) => setTimeout(r, 1500))])
          return text
        },
        cancel: () => recognition.abort(),
      }
    },
  }
}

/** The recognizer of this device, if any (set by the desktop and Android apps, else the browser's). */
let recognizer: Recognizer | null | undefined
export function setRecognizer(next: Recognizer | null) {
  recognizer = next
}
const current = () => (recognizer === undefined ? (recognizer = browserRecognizer()) : recognizer)

/** Whether this device can listen (the mic button and ⌥ Space show only then); the desktop app always can. */
export const canListen = () => isDesktop || !!current()

let session: { stop(): Promise<string>; cancel(): void } | null = null
let dictation: { stop(): Promise<string>; cancel(): void } | null = null

/** Whether a text field can take dictation here: only with a real recognizer (the desktop app's is set at startup). */
export const canDictate = () => !!current()

/**
 * Free dictation into a text field: hears words without acting on them, and without the voice pill.
 * One listening at a time: null while a voice command (or another dictation) is being heard.
 */
export function dictate(onHeard: (text: string) => void) {
  const source = current()
  if (!source || session || dictation) return null
  const listening = source.start(onHeard, { hints: [] })
  const end = () => {
    if (dictation === handle) dictation = null
  }
  const handle = {
    stop: () => {
      end()
      return listening.stop()
    },
    cancel: () => {
      end()
      listening.cancel()
    },
  }
  return (dictation = handle)
}

/** Quiet after the last words before a tapped command acts on its own. */
export const SILENCE_MS = 1500
/** Nothing heard by then: a tapped command stops listening without acting. */
export const NOTHING_MS = 8000
let silence: ReturnType<typeof setTimeout> | undefined

/**
 * Listens for a command. `untilSilence` (the mic tapped, nothing held): acts once the person has
 * stopped talking; held (⌥ Space, the desktop's key), it acts on release.
 */
export function startListening(untilSilence = false) {
  const source = current()
  if (!source || session || dictation) return
  clearTimeout(clearing)
  voice.set({ phase: 'listening', heard: '' })
  const wait = (ms: number, act: boolean) => {
    clearTimeout(silence)
    if (untilSilence) silence = setTimeout(() => void stopListening(act), ms)
  }
  wait(NOTHING_MS, false)
  session = source.start((heard) => {
    voice.set({ phase: 'listening', heard })
    if (heard.trim()) wait(SILENCE_MS, true)
  })
}

/** Stops listening and acts on the words (unless `act` is false: cancelled). */
export async function stopListening(act = true) {
  clearTimeout(silence)
  const listening = session
  session = null
  if (!listening) return
  if (!act) {
    listening.cancel()
    voice.set(null)
    return
  }
  voice.set((now) => ({ phase: 'working', heard: now?.heard ?? '' }))
  // A command that never says it's done (a search that doesn't answer, an action that hangs):
  // the pill doesn't stay, from the moment the person stops speaking.
  clearTimeout(clearing)
  clearing = setTimeout(() => voice.set(null), 15_000)
  const heard = (await listening.stop()).trim()
  if (!heard) return voice.set(null)
  voice.set({ phase: 'working', heard })
  try {
    actOnSpeech(heard)
  } catch (e) {
    answer({ key: 'failed' })
    toast.error((e as Error).message)
  }
}

/** The open page's actions (a title's page offers play, shuffle, queue, Favorites…). */
const pageActions = () => Object.values(paletteCommands.get()).flatMap((group) => group.items)

/** Which of the page's actions each command said alone means. */
const HERE_MATCH: Record<HereAction, (item: { id: string; label: string }) => boolean> = {
  play: (i) => i.id === 'page:play' || i.id === 'page:next-up',
  shuffle: (i) => i.id === 'page:shuffle',
  start: (i) => i.id === 'page:start',
  watched: (i) => i.id === 'page:watched',
  queue: (i) => /^add to queue$/i.test(i.label),
  'play next': (i) => /^play next$/i.test(i.label),
  favorite: (i) => /^add to favorites$/i.test(i.label),
  later: (i) => /^save for later$/i.test(i.label),
  download: (i) => /^(download|keep offline)$/i.test(i.label),
}

/** What "play" and "shuffle" do where the page offers nothing: the music. What they say back. */
const ELSEWHERE: Partial<Record<HereAction, () => Reply>> = {
  play: () => {
    const state = queue.get()
    if (!state) return { key: 'nothing-to-play' }
    if (state.paused) (playerToggle.current ?? resume)()
    return { key: 'playing' }
  },
  shuffle: () => ({ key: queue.get() ? (shuffleQueue(), 'queue-shuffled') : 'nothing-to-shuffle' }),
}

/** What a page's action says once done ("play" on an artist's page: "Playing"). */
const HERE_REPLY: Record<HereAction, Reply['key']> = { play: 'play', shuffle: 'shuffle', start: 'from-start', queue: 'queue', 'play next': 'play-next', watched: 'watched', favorite: 'favorite', later: 'later', download: 'download' }

/** How long a page's action may take before the pill says so and goes. */
const ACTION_MS = 6000

/** A command said alone: on the open page's title ("play" on an artist's page plays it), else the music. */
function actHere(action: HereAction) {
  const found = pageActions().find(HERE_MATCH[action])
  if (found?.run) {
    const run = found.run
    const late = new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), ACTION_MS))
    return void Promise.race([Promise.resolve().then(run), late]).then(
      (outcome) => (outcome === 'late' ? voiceDone(`Still working on “${found.label}”`, { key: 'still-working' }) : voiceDone(found.label, { key: HERE_REPLY[action] })),
      (e: Error) => {
        answer({ key: 'failed' })
        toast.error(e.message)
      },
    )
  }
  const elsewhere = ELSEWHERE[action]
  if (elsewhere) return answer(elsewhere())
  voiceDone(`Nothing here to ${action === 'watched' ? 'mark watched' : action === 'favorite' ? 'add to Favorites' : action === 'later' ? 'save for later' : action}`, { key: 'nothing-here' })
}

/** A volume change asked by voice, for the player to apply (with when, so the same change twice counts). */
export const voiceVolume = createStore<{ by?: number; mute?: boolean; at: number } | null>(null)

/** Shows a reply in English (the UI's language) and says it in the spoken one. */
const answer = (spoken: Reply) => voiceDone(reply('en', spoken).text, spoken)

const PLAYER: Record<PlayerCommand, () => Reply> = {
  pause: () => {
    if (queue.get() && !queue.get()!.paused) playerToggle.current?.()
    return { key: 'paused' }
  },
  next: () => ({ key: step(1) ? 'next' : 'nothing-after' }),
  previous: () => ({ key: step(-1) ? 'previous' : 'nothing-before' }),
  stop: () => {
    stop()
    return { key: 'stopped' }
  },
  'repeat-all': () => ({ key: queue.get() ? (setRepeat('all'), 'repeat-all') : 'nothing-playing' }),
  'repeat-one': () => ({ key: queue.get() ? (setRepeat('one'), 'repeat-one') : 'nothing-playing' }),
  'repeat-off': () => ({ key: queue.get() ? (setRepeat('off'), 'repeat-off') : 'nothing-playing' }),
  louder: () => (voiceVolume.set({ by: 0.15, at: Date.now() }), { key: 'louder' }),
  softer: () => (voiceVolume.set({ by: -0.15, at: Date.now() }), { key: 'softer' }),
  mute: () => (voiceVolume.set({ mute: true, at: Date.now() }), { key: 'muted' }),
}

/** The next result is an agent's: shown, not said aloud. */
let quiet = false

/** An agent's command in words ("play Sintel"), run like a voice command: what came of it, in words. */
export function actForAgent(said: string, waitMs = 8000): Promise<string> {
  quiet = true
  const before = voice.get()
  return new Promise((resolve) => {
    const finish = (result: string) => {
      clearTimeout(late)
      unsubscribe()
      resolve(result)
    }
    const late = setTimeout(() => finish('Still working on it'), waitMs)
    const unsubscribe = voice.subscribe(() => {
      const now = voice.get()
      if (now !== before && now?.phase === 'done') finish(now.result ?? 'Done')
    })
    actOnSpeech(said)
  })
}

/** A player control from an agent: what it did, in words (nothing said aloud). */
export function playerForAgent(command: PlayerCommand | 'play'): string {
  return reply('en', command === 'play' ? ELSEWHERE.play!() : PLAYER[command]()).text
}

/** Acts on spoken words: the player at once, else the quick finder. */
export function actOnSpeech(said: string) {
  const what = interpret(said)
  if (what.kind === 'player') return answer(PLAYER[what.command]())
  if (what.kind === 'here') return actHere(what.action)
  spoken.set({ text: what.text, at: Date.now() })
  setPaletteOpen(true)
}

/** ⌥ Space held: listens while held (in the app; the desktop app also listens from other apps). */
export function installVoiceKey() {
  const down = (event: KeyboardEvent) => {
    if (event.code !== 'Space' || !event.altKey || event.ctrlKey || event.metaKey || !canListen()) return
    event.preventDefault()
    if (!event.repeat) startListening()
  }
  const up = (event: KeyboardEvent) => {
    if (!session || (event.code !== 'Space' && event.key !== 'Alt')) return
    event.preventDefault()
    void stopListening()
  }
  addEventListener('keydown', down, true)
  addEventListener('keyup', up, true)
  return () => {
    removeEventListener('keydown', down, true)
    removeEventListener('keyup', up, true)
  }
}
