import { requireOptionalNativeModule } from 'expo'
import { storage } from './storage'
import { createStore } from './store'

/**
 * The full player's cover moving with the bass ("React to the music", web lib/membrane.ts): off
 * unless turned on on this TV. The bass comes from modules/bass-tap (missing in a build without it,
 * Expo Go, and on Android TV, where music plays elsewhere).
 */
const KEY = 'membrane'
const native = requireOptionalNativeModule<{ addListener(event: 'onBass', listener: (event: { level: number }) => void): { remove(): void } }>('BassTap')

export const membrane = createStore(false)
/** Whether this TV can hear a song's bass. */
export const canHearBass = !!native

export async function loadMembrane() {
  membrane.set((await storage.get(KEY).catch(() => null)) === 'on')
}

export function setMembrane(on: boolean) {
  membrane.set(on)
  void storage.set(KEY, on ? 'on' : 'off').catch(() => {})
}

/** Listens to the playing song's bass (its RMS, any scale) until the returned function is called. */
export function hearBass(heard: (level: number) => void): () => void {
  const subscription = native?.addListener('onBass', ({ level }) => heard(level))
  return () => subscription?.remove()
}
