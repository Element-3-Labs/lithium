import { storage } from './storage'
import { createStore } from './store'

/** "Glow" on the full player's audio spectrum (web lib/coverGlow.ts): on unless turned off on this TV. */
const KEY = 'cover-glow'
export const coverGlow = createStore(true)
export async function loadCoverGlow() {
  coverGlow.set((await storage.get(KEY).catch(() => null)) !== 'off')
}
export function setCoverGlow(on: boolean) {
  coverGlow.set(on)
  void storage.set(KEY, on ? 'on' : 'off').catch(() => {})
}
