import type { ApiClient, Schemas } from '@lithium/api-client'
import { type AssistantAction, type Exchange, messagesOf, titleRef, unwrap } from '@lithium/core'
import { type Href, router } from 'expo-router'
import { openTitle } from '@/components/ItemMenu'
import { mayUseAi } from './aiConsent'
import { addToQueue, notice, playableOf, playNow, playRadio, queue, shufflePlay } from './queue'
import { createStore } from './store'

/**
 * The AI assistant on the Apple TV (web lib/assistant.ts): questions said through the keyboard's
 * dictation, answered with tiles and buttons that act only when pressed. The server runs the model.
 */

export { assistantButton, loadAssistantButton, setAssistantButton } from './assistantButton'

/** What the server offers this person: on, and a model answers them. */
export const assistantInfo = createStore<(Schemas['MyAssistant'] & { key: string }) | null>(null)
export async function loadAssistant(api: ApiClient, key: string) {
  try {
    assistantInfo.set({ ...(await unwrap(api.GET('/api/v1/me/assistant'))), key })
  } catch {
    assistantInfo.set(null)
  }
}
export const assistantReady = (key: string) => {
  const info = assistantInfo.get()
  return !!info && info.enabled && info.available && info.key === key
}

export const assistantOpen = createStore(false)
export const thinking = createStore(false)
export const conversation = createStore<{ key: string; exchanges: Exchange[] }>({ key: '', exchanges: [] })
export const newConversation = (key: string) => conversation.set({ key, exchanges: [] })

/** The title page shown (`/title/s-<key>-<id>`), what plays: for "what's this about?". */
function context(key: string, path: string): Schemas['AssistantContext'] {
  const title = new RegExp(`^/title/s-${key.replace(/[^\w]/g, '\\$&')}-(\\d+)`).exec(decodeURIComponent(path))?.[1]
  const now = queue.get()
  const playing = now?.items[now.index]
  return { page: path, title_id: title ? Number(title) : null, playing_id: playing && playing.server === key && !playing.preview ? playing.item.id : null, watching_with: [] }
}

/** Asks; the answer joins the conversation. Spoken (dictated) here always: replies stay on screen (no speech). */
export async function ask(api: ApiClient, key: string, question: string, path: string) {
  const text = question.trim()
  if (!text) return
  assistantOpen.set(true)
  try {
    if (!(await mayUseAi(api, key))) return
  } catch (e) {
    return notice.set({ text: (e as Error).message, tone: 'error' })
  }
  if (conversation.get().key !== key) newConversation(key)
  const before = conversation.get().exchanges
  const at = before.length
  conversation.set({ key, exchanges: [...before, { question: text }] })
  thinking.set(true)
  const settle = (done: Partial<Exchange>) => conversation.set((c) => (c.key === key ? { ...c, exchanges: c.exchanges.map((e, i) => (i === at ? { ...e, ...done } : e)) } : c))
  try {
    settle({ answer: await unwrap(api.POST('/api/v1/assistant', { body: { messages: messagesOf(before, text), context: context(key, path) } })) })
  } catch (e) {
    settle({ error: (e as Error).message })
  } finally {
    thinking.set(false)
  }
}

const VIDEO = new Set(['movie', 'show', 'season', 'episode'])

/** Runs a button of an answer (web `runAction`). */
export async function runAction(api: ApiClient, key: string, action: AssistantAction, items: Schemas['Item'][]) {
  const chosen = (action.item_ids ?? []).map((id) => items.find((i) => i.id === id)).filter((i): i is Schemas['Item'] => !!i)
  switch (action.kind) {
    case 'play':
    case 'shuffle':
    case 'queue': {
      const video = chosen.find((i) => VIDEO.has(i.kind))
      if (video && action.kind === 'play') {
        assistantOpen.set(false)
        return openTitle(titleRef(video, key), 'play')
      }
      const entries = (await Promise.all(chosen.filter((i) => !VIDEO.has(i.kind)).map((i) => playableOf(api, key, { item: i.id })))).flat()
      if (!entries.length) return notice.set('Nothing here plays in the queue.')
      if (action.kind === 'queue') addToQueue(entries)
      else if (action.kind === 'shuffle') shufflePlay(entries)
      else playNow(entries)
      return
    }
    case 'radio': {
      const seed = chosen[0]
      if (seed && !(await playRadio(api, key, { seed: seed.id }, seed.title))) notice.set('Nothing to play on this radio yet.')
      return
    }
    case 'save_playlist': {
      const name = action.name?.trim() || 'From the assistant'
      const made = await unwrap(api.POST('/api/v1/playlists', { body: { name } }))
      if (chosen.length) await unwrap(api.POST('/api/v1/playlists/{id}/items', { params: { path: { id: made.id } }, body: { item_ids: chosen.map((i) => i.id) } }))
      return notice.set({ text: `Playlist “${name}” saved.`, tone: 'success' })
    }
    case 'request':
      await unwrap(api.POST('/api/v1/requests', { body: { kind: action.media ?? 'movie', provider_id: action.provider_id ?? '' } }))
      return notice.set({ text: 'Requested. You’ll be told when it’s in.', tone: 'success' })
    case 'follow':
      await unwrap(api.POST('/api/v1/wanted', { body: { kind: action.media ?? 'movie', provider_id: action.provider_id ?? '', library_id: action.library_id ?? 0 } }))
      return notice.set({ text: 'Added to the wanted list.', tone: 'success' })
    case 'rematch': {
      const id = action.item_ids?.[0]
      if (id == null) return
      await unwrap(api.PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id } }, body: { provider_id: action.provider_id ?? '' } }))
      notice.set({ text: 'Matched again.', tone: 'success' })
      // Its page doesn't follow the server's changes: opened anew, it shows the right title.
      assistantOpen.set(false)
      return openTitle(`s-${key}-${id}`)
    }
    case 'open':
      if (!action.path) return
      assistantOpen.set(false)
      router.push(action.path as Href)
      return
    case 'apply':
      // A prepared change is a card in the panel, applied there.
      return
  }
}
