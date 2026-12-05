import { speech } from './androidVoice'
import { shell } from './connection'
import { createStore } from './store'

const KEY = 'lithium-answer-aloud'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

/** This device's choice: voice commands answer aloud (on by default). */
export const answerAloud = createStore(read())
export function setAnswerAloud(on: boolean) {
  answerAloud.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

const same = (a: string, b: string) => a.replace('_', '-').toLowerCase() === b.toLowerCase()

/** Says `text` in `lang` (`fr-FR`), with the device's text-to-speech; silent without one, or without a voice for that language. */
export function speak({ text, lang }: { text: string; lang: string }) {
  if (!text || !answerAloud.get()) return
  // The Android web view has no speechSynthesis: the app speaks.
  if (shell()?.platform === 'android') return void speech?.speak({ text, language: lang }).catch(() => {})
  const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis
  if (!synth) return
  const voices = synth.getVoices()
  const language = lang.split('-')[0]!.toLowerCase()
  const voice = voices.find((v) => same(v.lang, lang)) ?? voices.find((v) => v.lang.toLowerCase().startsWith(language))
  // Voices not loaded yet (Chrome loads them late): the browser picks one for the language.
  if (voices.length && !voice) return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = lang
  if (voice) utterance.voice = voice
  synth.cancel()
  synth.speak(utterance)
}
