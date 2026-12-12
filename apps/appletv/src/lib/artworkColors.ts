import { storage } from './storage'
import { createStore } from './store'

/** This TV's choice (web lib/artworkColors.ts): pages take the colours of the artwork they show (on by default). */
export const artworkColors = createStore(true)

export async function loadArtworkColors() {
  artworkColors.set((await storage.get('artworkColors').catch(() => null)) !== 'off')
}

export function setArtworkColors(on: boolean) {
  artworkColors.set(on)
  void storage.set('artworkColors', on ? 'on' : 'off').catch(() => {})
}
