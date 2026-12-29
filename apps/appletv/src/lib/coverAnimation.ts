import { type CoverAnimation, coverAnimationOf } from '@lithium/core'
import { storage } from './storage'
import { createStore } from './store'

/** What the full player shows in the cover's square, chosen on this TV (web lib/coverAnimation.ts). */
const KEY = 'cover-animation'
export const coverAnimation = createStore<CoverAnimation>('covers')
export async function loadCoverAnimation() {
  coverAnimation.set(coverAnimationOf(await storage.get(KEY).catch(() => null)))
}
export function setCoverAnimation(animation: CoverAnimation) {
  coverAnimation.set(animation)
  void storage.set(KEY, animation).catch(() => {})
}
