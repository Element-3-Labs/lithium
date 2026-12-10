import { storage } from './storage'
import { createStore } from './store'

/** "Let agents control this app" (web lib/agentControl.ts): on by default, on this TV. */
export const agentControl = createStore({ allow: true })

const KEY = 'agentControl'

/** Reads this TV's choice (once, at launch). */
export async function loadAgentControl() {
  agentControl.set({ allow: (await storage.get(KEY).catch(() => null)) !== 'false' })
}

export function setAgentControl(allow: boolean) {
  agentControl.set({ allow })
  void storage.set(KEY, String(allow)).catch(() => {})
}
