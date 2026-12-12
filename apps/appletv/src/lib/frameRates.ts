import { storage } from './storage'
import { createStore } from './store'

/** Whether this TV shows its frame rates in a corner (Settings → Appearance), for troubleshooting. Off by default. */
export const frameRates = createStore(false)

export async function loadFrameRates() {
  frameRates.set((await storage.get('frameRates').catch(() => null)) === 'on')
}

export function setFrameRates(on: boolean) {
  frameRates.set(on)
  void storage.set('frameRates', on ? 'on' : 'off').catch(() => {})
}
