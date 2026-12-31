import { type Beat, DRUMS_EDGES, DRUMS_LAYERS, drumsWeights, pickDrums } from '@lithium/core'
import { requireOptionalNativeModule } from 'expo'
import { storage } from './storage'
import { createStore } from './store'

/**
 * "React to the music" in the full player (web lib/membrane.ts): the covers move with the bass, off unless
 * turned on on this TV; the drums throw the caged logo at the walls, on unless turned off. The bass comes from modules/bass-tap (missing in a build without it,
 * Expo Go, and on Android TV, where music plays elsewhere).
 */
const KEY = 'membrane'
const LOGO_KEY = 'logo-reacts'
const native = requireOptionalNativeModule<{ addListener(event: 'onBass', listener: (event: { level: number; place: number }) => void): { remove(): void }; addListener(event: 'onSpectrum', listener: (event: { levels: number[] }) => void): { remove(): void }; read?(url: string, weights: Uint8Array, edges: number[], layers: number[][]): Promise<Uint8Array | null> }>('BassTap')

export const membrane = createStore(false)
export const logoReacts = createStore(true)
/** Whether this TV can hear a song's bass. */
export const canHearBass = !!native

export async function loadMembrane() {
  membrane.set((await storage.get(KEY).catch(() => null)) === 'on')
  logoReacts.set((await storage.get(LOGO_KEY).catch(() => null)) !== 'off')
}

export function setMembrane(on: boolean) {
  membrane.set(on)
  void storage.set(KEY, on ? 'on' : 'off').catch(() => {})
}

export function setLogoReacts(on: boolean) {
  logoReacts.set(on)
  void storage.set(LOGO_KEY, on ? 'on' : 'off').catch(() => {})
}

/** Listens to the playing song's bass (its RMS, any scale), with where the song is (s), until the returned function is called. */
export function hearBass(heard: (level: number, place: number) => void): () => void {
  const subscription = native?.addListener('onBass', ({ level, place }) => heard(level, place))
  return () => subscription?.remove()
}

/** Listens to all the playing song's sound (core `spectrumBands`, about 30 times a second), until the returned function is called. Silent for a song the tap can't hear. */
export function hearSpectrum(heard: (levels: number[]) => void): () => void {
  const subscription = native?.addListener('onSpectrum', ({ levels }) => heard(levels))
  return () => subscription?.remove()
}

/** The last song read: playing on after a pause, or the player opened again, doesn't read it anew. */
let read: { url: string; drums: Promise<Beat | null> } | null = null
/** When each drum of the song at `url` falls, and how hard (web lib/songDrums.ts): the TV reads it once, natively. Null when it can't. */
export function songDrums(url: string): Promise<Beat | null> {
  if (read?.url === url) return read.drums
  const layers = DRUMS_LAYERS.map(({ from, to, wide, apart }) => [from, to, wide, apart])
  const drums = (native?.read?.(url, new Uint8Array(drumsWeights().buffer), DRUMS_EDGES, layers) ?? Promise.resolve(null))
    // Heard natively (core `hearDrums`, as 32-bit numbers): too long for JavaScript here.
    .then((bytes) => bytes && pickDrums(new Float32Array(bytes.slice().buffer), () => new Promise((done) => setTimeout(done))))
    .catch(() => {
      if (read?.url === url) read = null
      return null
    })
  read = { url, drums }
  return drums
}
