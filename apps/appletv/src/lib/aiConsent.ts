import type { ApiClient, Schemas } from '@lithium/api-client'
import { aiConsentKey, unwrap } from '@lithium/core'
import { storage } from './storage'
import { createStore } from './store'

/** The person's permission, on this Apple TV, to send their questions to an AI model (web lib/aiConsent.ts). */
const KEY = 'aiConsent'
export const aiConsents = createStore<string[]>([])
export async function loadConsents() {
  try {
    const stored: unknown = JSON.parse((await storage.get(KEY)) ?? '[]')
    if (Array.isArray(stored)) aiConsents.set(stored.filter((k): k is string => typeof k === 'string'))
  } catch {
    // Unreadable: asked again.
  }
}
function save(next: string[]) {
  aiConsents.set(next)
  void storage.set(KEY, JSON.stringify(next)).catch(() => {})
}

type Model = Schemas['AssistantModel']
export const hasConsent = (key: string, uid: string, model: Model) => aiConsents.get().includes(aiConsentKey(key, uid, model))
export const withdrawConsent = (key: string, uid: string, model: Model) => save(aiConsents.get().filter((k) => k !== aiConsentKey(key, uid, model)))

/** The question shown (AiConsentDialog), and what its answer settles. */
export const consentAsked = createStore<{ model: string; answer: (yes: boolean) => void } | null>(null)

/** Whether the model answering may be sent something: asks the person the first time. A model the server runs itself sends nothing out. */
export async function mayUseAi(api: ApiClient, key: string): Promise<boolean> {
  const [mine, me] = await Promise.all([unwrap(api.GET('/api/v1/me/assistant')), unwrap(api.GET('/api/v1/me')), loadConsents()])
  const model = mine.models.find((m) => m.id === mine.effective)
  // No model: the server says so itself.
  if (!model || model.on_server || hasConsent(key, me.uid, model)) return true
  consentAsked.get()?.answer(false)
  const yes = await new Promise<boolean>((answer) => consentAsked.set({ model: model.name, answer }))
  consentAsked.set(null)
  if (yes) save([...aiConsents.get(), aiConsentKey(key, me.uid, model)])
  return yes
}
