import type { Schemas } from '@lithium/api-client'
import { aiConsentKey, unwrap } from '@lithium/core'
import { api, servers } from './servers'
import { createStore } from './store'

/** The person's permission, on this device, to send their questions to an AI model; asked once per model. */
const KEY = 'lithium-ai-consent'
function read(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}
export const aiConsents = createStore(read())
function save(next: string[]) {
  aiConsents.set(next)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage off: asked again after a reload.
  }
}

type Model = Schemas['AssistantModel']
const keyOf = (server: string, model: Model) => aiConsentKey(server, servers.get().find((s) => s.key === server)?.user?.uid ?? '', model)

export const hasConsent = (server: string, model: Model) => aiConsents.get().includes(keyOf(server, model))
export const withdrawConsent = (server: string, model: Model) => save(aiConsents.get().filter((k) => k !== keyOf(server, model)))

/** The question shown (AiConsentDialog), and what its answer settles. */
export const consentAsked = createStore<{ model: string; answer: (yes: boolean) => void } | null>(null)

/** Whether the model answering on `server` may be sent something: asks the person the first time. A model the server runs itself sends nothing out. */
export async function mayUseAi(server: string): Promise<boolean> {
  const mine = await unwrap(api(server).GET('/api/v1/me/assistant'))
  const model = mine.models.find((m) => m.id === mine.effective)
  // No model: the server says so itself.
  if (!model || model.on_server || hasConsent(server, model)) return true
  consentAsked.get()?.answer(false)
  const yes = await new Promise<boolean>((answer) => consentAsked.set({ model: model.name, answer }))
  consentAsked.set(null)
  if (yes) save([...aiConsents.get(), keyOf(server, model)])
  return yes
}
