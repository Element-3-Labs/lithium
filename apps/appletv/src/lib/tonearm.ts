import { storage } from './storage'
import { createStore } from './store'

/** "Tonearm" on the full player's vinyl (web lib/tonearm.ts): on unless turned off on this TV. */
const KEY = 'tonearm'
export const tonearm = createStore(true)
export async function loadTonearm() {
  tonearm.set((await storage.get(KEY).catch(() => null)) !== 'off')
}
export function setTonearm(on: boolean) {
  tonearm.set(on)
  void storage.set(KEY, on ? 'on' : 'off').catch(() => {})
}
