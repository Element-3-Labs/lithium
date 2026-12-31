import { storage } from './storage'
import { createStore } from './store'

/** The visualizer the full player shows, chosen on this TV (web lib/coverAnimation.ts): its id as kept, `visualizerOf` says which it is. */
const KEY = 'cover-animation'
export const coverAnimation = createStore<string | null>(null)
export async function loadCoverAnimation() {
  coverAnimation.set(await storage.get(KEY).catch(() => null))
}
export function setCoverAnimation(id: string) {
  coverAnimation.set(id)
  void storage.set(KEY, id).catch(() => {})
}
