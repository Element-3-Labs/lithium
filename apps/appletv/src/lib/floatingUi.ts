import { radius } from '@/theme'
import { storage } from './storage'
import { createStore } from './store'

/** This TV's choice (web lib/floatingUi.ts): the sidebar and the player bar float, inset with rounded corners (on by default). */
export const floatingUi = createStore(true)

/** A floating panel's edge (web `floating:rounded-xl floating:border floating:shadow-lg`); its border colour is the theme's. */
export const floatingPanel = { borderRadius: radius.xl, borderWidth: 1, boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)' }

export async function loadFloatingUi() {
  const on = await storage.get('floatingUi').catch(() => null)
  floatingUi.set(on !== 'off')
}

export function setFloatingUi(on: boolean) {
  floatingUi.set(on)
  void storage.set('floatingUi', on ? 'on' : 'off').catch(() => {})
}
