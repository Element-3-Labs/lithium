import type { ApiClient, Schemas } from '@lithium/api-client'
import { type HereAction, interpret, type PlayerCommand, type Reply, reply, titleRef, toEntries, unwrap } from '@lithium/core'
import { type Href, router } from 'expo-router'
import { openTitle } from '@/components/ItemMenu'
import { ask, assistantReady } from './assistant'
import { addToQueue, playableOf, playerToggle, playNext, playNow, playRadio, queue, resume, setRepeat, shuffleQueue, step, stop } from './queue'
import { createStore } from './store'
import { clearMatch, nothingHere, parseVerb, VERB_LABEL, type Verb } from './voiceCommand'

/**
 * Voice commands on the Apple TV (web lib/voice.ts). tvOS gives apps no microphone: "Speak a command"
 * opens the system keyboard (components/VoiceHost.tsx), where holding Siri dictates, and the words act as the web's do. Player
 * commands act at once; anything else is looked for, as the web's quick finder does, and a clear
 * match runs ("play Muse"); otherwise Search opens with the words, to choose.
 * Replies show, never spoken.
 */

/** Where a command is: being worked out, or done with what it did (web `VoiceState`). */
export type VoiceState = { phase: 'listening' | 'working' | 'done'; heard: string; result?: string }
export const voice = createStore<VoiceState | null>(null)
/** Starts listening: opens the keyboard (set by VoiceHost); `toAssistant`: the words are a question for the assistant. */
export const listen: { current: ((toAssistant?: boolean) => void) | null } = { current: null }

/** A result shows 2.5 s, then the pill goes (web `voice.ts`). */
const SHOWN_MS = 2500
let clearing: ReturnType<typeof setTimeout> | undefined

/** Shows a reply in English, the UI's language (web `answer`). */
const text = (spoken: Reply) => reply('en', spoken).text

/** Player commands said alone, on the music (web `PLAYER`). */
const PLAYER: Record<PlayerCommand, () => string> = {
  pause: () => {
    if (queue.get() && !queue.get()!.paused) playerToggle.current?.()
    return text({ key: 'paused' })
  },
  next: () => text({ key: step(1) ? 'next' : 'nothing-after' }),
  previous: () => text({ key: step(-1) ? 'previous' : 'nothing-before' }),
  stop: () => {
    stop()
    return text({ key: 'stopped' })
  },
  'repeat-all': () => text({ key: queue.get() ? (setRepeat('all'), 'repeat-all') : 'nothing-playing' }),
  'repeat-one': () => text({ key: queue.get() ? (setRepeat('one'), 'repeat-one') : 'nothing-playing' }),
  'repeat-off': () => text({ key: queue.get() ? (setRepeat('off'), 'repeat-off') : 'nothing-playing' }),
  // tvOS sets the volume on the TV or the receiver, never in an app.
  louder: () => 'No volume control here',
  softer: () => 'No volume control here',
  mute: () => 'No volume control here',
}

/** "play" and "shuffle" said alone: the music, as where the web's page offers nothing. */
function here(action: HereAction): string {
  if (action === 'play') {
    const state = queue.get()
    if (!state) return text({ key: 'nothing-to-play' })
    if (state.paused || state.closed) (playerToggle.current ?? resume)()
    return text({ key: 'playing' })
  }
  if (action === 'shuffle') return text({ key: queue.get() ? (shuffleQueue(), 'queue-shuffled') : 'nothing-to-shuffle' })
  return nothingHere(action)
}

/** Runs a verb on a found title, as its menu on this TV does. */
async function runVerb(api: ApiClient, key: string, verb: Verb, item: Schemas['Item']) {
  const ref = titleRef(item, key)
  if (verb === 'start radio') {
    if (item.kind !== 'artist' && item.kind !== 'album' && item.kind !== 'track') throw new Error('A radio starts from an artist, an album or a song.')
    if (!(await playRadio(api, key, { seed: item.id }, item.title))) throw new Error('Nothing to play on this radio yet.')
    return
  }
  // A radio library's station plays live, its radio plays its music (web agentControl `playRadioHere`).
  if (item.kind === 'station') return playNow(toEntries(key, [item]))
  if (item.kind === 'mix') {
    if (!(await playRadio(api, key, { mix: item.id }, item.title))) throw new Error('Nothing to play on this radio yet.')
    return
  }
  const music = item.kind === 'artist' || item.kind === 'album' || item.kind === 'track' || verb === 'queue' || verb === 'play next' || verb === 'shuffle'
  if (!music) return openTitle(ref, 'play')
  const entries = await playableOf(api, key, { item: item.id }, verb === 'shuffle')
  if (!entries.length) throw new Error('Nothing to play here.')
  if (verb === 'queue') addToQueue(entries)
  else if (verb === 'play next') playNext(entries)
  else playNow(entries)
}

/** Looks for the words, as the quick finder: a clear match runs or opens; else the assistant answers (when there is one), or Search shows the choices. */
async function find(api: ApiClient, key: string, words: string, path?: string): Promise<string> {
  const said = parseVerb(words)
  const verb = said?.verb ?? null
  const searched = said?.rest ?? words
  const found = await unwrap(api.GET('/api/v1/search/everything', { params: { query: { q: searched, limit: 8 } } }))
  const hits = found.items.map((hit) => ({ title: hit.item.title, kind: hit.item.kind, item: hit.item }))
  const at = clearMatch(hits, searched, verb)
  if (at != null) {
    const { item } = hits[at]!
    if (verb && verb !== 'request' && verb !== 'open') {
      await runVerb(api, key, verb, item)
      return `${VERB_LABEL[verb]} ${item.title}`
    }
    openTitle(titleRef(item, key))
    return text({ key: 'title', subject: item.title })
  }
  // No clear match: the assistant takes the words, when there is one (not for an agent's command).
  if (path !== undefined && assistantReady(key)) {
    void ask(api, key, words, path)
    return 'Asking the assistant…'
  }
  // A person named exactly, else the choices.
  const person = !verb || verb === 'open' ? found.people.find((p) => p.name.toLowerCase() === searched.toLowerCase()) : undefined
  if (person) {
    router.push(`/people/${encodeURIComponent(key)}/${person.id}` as Href)
    return person.name
  }
  // An agent is told there's nothing, rather than that the person has a choice.
  if (path === undefined && !hits.length && !found.people.length) throw new Error(`Nothing called “${searched}”.`)
  router.push({ pathname: '/search', params: { q: searched } })
  return text({ key: 'choose-one' })
}

/** Acts on words said or typed: what came of it, in words (shown by the voice screen, answered to agents). */
export async function actOnWords(api: ApiClient, key: string, said: string, path?: string): Promise<string> {
  const what = interpret(said)
  if (what.kind === 'player') return PLAYER[what.command]()
  if (what.kind === 'here') return here(what.action)
  return find(api, key, what.text, path)
}

/** A command from the voice screen, shown as it goes. */
export async function speakCommand(api: ApiClient, key: string, heard: string, path?: string) {
  const words = heard.trim()
  if (!words) return
  voice.set({ phase: 'working', heard: words })
  const result = await actOnWords(api, key, words, path).catch((e: Error) => `${text({ key: 'failed' })}: ${e.message}`)
  voice.set({ phase: 'done', heard: words, result })
  clearTimeout(clearing)
  clearing = setTimeout(() => voice.get()?.phase === 'done' && voice.set(null), SHOWN_MS)
}
