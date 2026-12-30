import { storage } from './storage'
import { createStore } from './store'

/** "Glow" on the full player's audio spectrum (web lib/coverGlow.ts): off unless turned on on this TV. */
const KEY = 'cover-glow'
export const coverGlow = createStore(false)
export async function loadCoverGlow() {
  coverGlow.set((await storage.get(KEY).catch(() => null)) === 'on')
}
export function setCoverGlow(on: boolean) {
  coverGlow.set(on)
  void storage.set(KEY, on ? 'on' : 'off').catch(() => {})
}
