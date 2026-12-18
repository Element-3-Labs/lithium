import type { Schemas } from '@lithium/api-client'
import { type AssistantAction, type Exchange, messagesOf, parseRef, unwrap } from '@lithium/core'
import { toast } from 'sonner'
import { mayUseAi } from './aiConsent'
import { spokenLanguage } from './language'
import { currentNow } from './mediaSession'
import { playableOf, playNow, addToQueue, startRadio, shufflePlay } from './queue'
import { activeKey, api } from './servers'
import { createStore } from './store'

/**
 * The AI assistant: questions in words, answered with the app's own tiles and buttons. It talks to
 * the active server, which runs the model; the buttons run here, only when pressed.
 */

const BUTTON_KEY = 'lithium-assistant-button'
function readButton(): boolean {
  try {
    return localStorage.getItem(BUTTON_KEY) !== 'off'
  } catch {
    return true
  }
}
/** The person's choice: the floating button shows (on by default; synced as `assistant_button`). */
export const assistantButton = createStore(readButton())
export function setAssistantButton(on: boolean) {
  assistantButton.set(on)
  try {
    localStorage.setItem(BUTTON_KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}

/** What the active server offers this person: whether it's on, and a model answers them. */
export const assistantInfo = createStore<(Schemas['MyAssistant'] & { server: string }) | null>(null)
export async function loadAssistant(server = activeKey()) {
  if (!server) return assistantInfo.set(null)
  try {
    assistantInfo.set({ ...(await unwrap(api(server).GET('/api/v1/me/assistant'))), server })
  } catch {
    assistantInfo.set(null)
  }
}
/** Whether a question can be asked now. */
export const assistantReady = () => {
  const info = assistantInfo.get()
  return !!info && info.enabled && info.available && info.server === activeKey()
}

export const assistantOpen = createStore(false)
/** A question is being answered (the ring turns). */
export const thinking = createStore(false)
export const conversation = createStore<{ server: string; exchanges: Exchange[] }>({ server: '', exchanges: [] })

export const newConversation = () => conversation.set({ server: activeKey() ?? '', exchanges: [] })

/** What the person is looking at, for "what's this about?" and "more like this". */
function context(): Schemas['AssistantContext'] {
  const server = activeKey()
  const title = /^\/title\/([^/?#]+)/.exec(location.pathname)?.[1]
  const ref = title ? parseRef(decodeURIComponent(title)) : null
  const now = currentNow()
  const playing = now?.ref ? parseRef(now.ref) : null
  return {
    page: location.pathname,
    title_id: ref?.by === 'server' && ref.server === server ? ref.id : null,
    playing_id: playing?.by === 'server' && playing.server === server ? playing.id : null,
    position: playing ? now!.position : null,
    // shortcut: no multi-person "Who's watching?" exists on the web yet; household picks go by the household's profiles, which the server names to the model.
    watching_with: [],
  }
}

let asking: AbortController | null = null

/** Asks the assistant; the answer joins the conversation. `spoken`: asked by voice, so it answers in the spoken language. */
export async function ask(question: string, { spoken = false } = {}) {
  const text = question.trim()
  const server = activeKey()
  if (!text || !server) return
  assistantOpen.set(true)
  try {
    if (!(await mayUseAi(server))) return
  } catch (e) {
    return void toast.error((e as Error).message)
  }
  if (conversation.get().server !== server) newConversation()
  const before = conversation.get().exchanges
  const at = before.length
  conversation.set({ server, exchanges: [...before, { question: text }] })
  asking?.abort()
  const controller = (asking = new AbortController())
  thinking.set(true)
  const settle = (done: Partial<Exchange>) => conversation.set((c) => (c.server === server ? { ...c, exchanges: c.exchanges.map((e, i) => (i === at ? { ...e, ...done } : e)) } : c))
  try {
    const answer = await unwrap(
      api(server).POST('/api/v1/assistant', {
        body: { messages: messagesOf(before, text), context: context(), language: spoken ? spokenLanguage() : navigator.language },
        signal: controller.signal,
      }),
    )
    settle({ answer })
  } catch (e) {
    if (controller.signal.aborted) return
    settle({ error: (e as Error).message })
  } finally {
    if (asking === controller) {
      asking = null
      thinking.set(false)
    }
  }
}

/** Stops waiting for the answer being prepared. */
export function cancelAsking() {
  asking?.abort()
  asking = null
  thinking.set(false)
}

const VIDEO = new Set(['movie', 'show', 'season', 'episode'])

/** Runs a button of an answer: what it does is said in a toast. `navigate` opens pages. */
export async function runAction(action: AssistantAction, items: Schemas['Item'][], server: string, navigate: (to: string) => unknown) {
  const chosen = (action.item_ids ?? []).map((id) => items.find((i) => i.id === id)).filter((i): i is Schemas['Item'] => !!i)
  const client = api(server)
  switch (action.kind) {
    case 'play':
    case 'shuffle':
    case 'queue': {
      // A film or a show plays on its page (its versions, resume, Who's watching?).
      const video = chosen.find((i) => VIDEO.has(i.kind))
      if (video && action.kind === 'play') return void navigate(`/title/s-${server}-${video.id}?do=play`)
      const entries = (await Promise.all(chosen.filter((i) => !VIDEO.has(i.kind)).map((i) => playableOf(server, { item: i.id })))).flat()
      if (!entries.length) return void toast('Nothing here plays in the queue.')
      if (action.kind === 'queue') addToQueue(entries)
      else if (action.kind === 'shuffle') shufflePlay(entries)
      else playNow(entries)
      return
    }
    case 'radio': {
      const seed = chosen[0]
      if (seed) startRadio(server, { seed: seed.id }, seed.title)
      return
    }
    case 'save_playlist': {
      const name = action.name?.trim() || 'From the assistant'
      const made = await unwrap(client.POST('/api/v1/playlists', { body: { name } }))
      if (chosen.length) await unwrap(client.POST('/api/v1/playlists/{id}/items', { params: { path: { id: made.id } }, body: { item_ids: chosen.map((i) => i.id) } }))
      toast.success(`Playlist “${name}” saved.`, { action: { label: 'Open', onClick: () => void navigate(`/playlists/${encodeURIComponent(server)}/${made.id}`) } })
      return
    }
    case 'request':
      await unwrap(client.POST('/api/v1/requests', { body: { kind: action.media ?? 'movie', provider_id: action.provider_id ?? '' } }))
      return void toast.success('Requested. You’ll be told when it’s in.')
    case 'follow':
      await unwrap(client.POST('/api/v1/wanted', { body: { kind: action.media ?? 'movie', provider_id: action.provider_id ?? '', library_id: action.library_id ?? 0 } }))
      return void toast.success('Added to the wanted list.')
    case 'rematch': {
      const id = action.item_ids?.[0]
      if (id == null) return
      await unwrap(client.PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id } }, body: { provider_id: action.provider_id ?? '' } }))
      return void toast.success('Matched again.')
    }
    case 'open':
      if (action.path) navigate(action.path)
      return
    case 'apply':
      // A prepared change is a card in the panel, applied there.
      return
  }
}

/** ⌘I (Ctrl+I elsewhere) opens and closes the assistant, wherever focus is. */
export function installAssistantKey() {
  const down = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() !== 'i' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || !assistantReady()) return
    event.preventDefault()
    event.stopPropagation()
    assistantOpen.set(!assistantOpen.get())
  }
  addEventListener('keydown', down, true)
  return () => removeEventListener('keydown', down, true)
}
