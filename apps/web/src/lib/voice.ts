import { interpret, type PlayerCommand } from '@lithium/core'
import { paletteCommands, setPaletteOpen } from './commandPalette'
import { playerToggle, queue, resume, shuffleQueue, step, stop } from './queue'
import { isDesktop } from './desktop'
import { createStore } from './store'

/**
 * Voice: hold ⌥ Space (or the mic button), speak, release. Player commands act at once; anything
 * else goes to the quick finder, which runs a clear match ("play Muse") or shows the choices.
 */

/** Listening now, and what's heard so far (or last heard, for a moment after). */
export const voice = createStore<{ listening: boolean; heard: string } | null>(null)
/** Words for the quick finder to take (with when, so the same words twice still count). */
export const spoken = createStore<{ text: string; at: number } | null>(null)

/** Brings the app forward (the desktop app, when it's behind other apps); nothing elsewhere. */
let forward: () => void = () => {}
export const setBringForward = (next: () => void) => (forward = next)
export const bringForward = () => forward()

/** A way to turn speech into words on this device. */
export type Recognizer = { start(onHeard: (text: string) => void): { stop(): Promise<string>; cancel(): void } }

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

/** The browser's speech recognition (Chrome, Safari), when it has one; not in the desktop app, whose web view has an unreliable one. */
function browserRecognizer(): Recognizer | null {
  if (isDesktop) return null
  const Recognition = (window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => BrowserRecognition }).webkitSpeechRecognition
  if (!Recognition) return null
  return {
    start(onHeard) {
      const recognition = new Recognition()
      recognition.lang = navigator.language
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

export function startListening() {
  const source = current()
  if (!source || session) return
  voice.set({ listening: true, heard: '' })
  session = source.start((heard) => voice.set({ listening: true, heard }))
}

/** Stops listening and acts on the words (unless `act` is false: cancelled). */
export async function stopListening(act = true) {
  const listening = session
  session = null
  if (!listening) return
  if (!act) {
    listening.cancel()
    voice.set(null)
    return
  }
  const heard = (await listening.stop()).trim()
  voice.set(heard ? { listening: false, heard } : null)
  if (heard) actOnSpeech(heard)
  setTimeout(() => voice.set((now) => (now && !now.listening ? null : now)), 2500)
}

/** The open page's own action (`page:play` on a title's page: "Play Muse"), if it offers it. */
function pageAction(id: string): (() => unknown) | undefined {
  return Object.values(paletteCommands.get())
    .flatMap((group) => group.items)
    .find((item) => item.id === `page:${id}`)?.run
}

const PLAYER: Record<PlayerCommand, () => void> = {
  pause: () => {
    if (queue.get() && !queue.get()!.paused) playerToggle.current?.()
  },
  // "Play" on a title's page plays it; elsewhere it resumes the music.
  resume: () => {
    const play = pageAction('play')
    if (play) return void play()
    const state = queue.get()
    if (state?.paused) (playerToggle.current ?? resume)()
  },
  shuffle: () => {
    const shuffle = pageAction('shuffle')
    if (shuffle) return void shuffle()
    shuffleQueue()
  },
  next: () => void step(1),
  previous: () => void step(-1),
  stop: () => stop(),
}

/** Acts on spoken words: the player at once, else the quick finder. */
export function actOnSpeech(said: string) {
  const what = interpret(said)
  if (what.kind === 'player') return PLAYER[what.command]()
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
