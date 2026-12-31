import { type Beat, DRUMS_EDGES, DRUMS_LAYERS, drumsWeights, pickDrums } from '@lithium/core'
import { requireOptionalNativeModule } from 'expo'
import { useEffect, useState } from 'react'

/** What the full player hears of the song (web lib/membrane.ts), from modules/bass-tap: missing in a build without it, Expo Go, and on Android TV, where music plays elsewhere. */
const native = requireOptionalNativeModule<{ addListener(event: 'onBass', listener: (event: { level: number; place: number }) => void): { remove(): void }; addListener(event: 'onSpectrum', listener: (event: { levels: number[] }) => void): { remove(): void }; record?(on: boolean): void; slowDown?(): Promise<void>; speedUp?(): Promise<void>; read?(url: string, weights: Uint8Array, edges: number[], layers: number[][]): Promise<Uint8Array | null> }>('BassTap')

/** Whether this TV can hear a song's bass. */
export const canHearBass = !!native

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

/** The song is on the record that shows ("Vinyl"). */
let record = false
/** The song is on the record of "Vinyl" until the returned function is called: it slows down with it, and gathers speed (web lib/turntable.ts). */
export function onRecord(): () => void {
  record = true
  native?.record?.(true)
  return () => {
    record = false
    native?.record?.(false)
  }
}
/** Whether to pause the player now, for a song that's `paused`: on the record, once it slowed down. */
export function usePauseOnRecord(paused: boolean): boolean {
  const [still, setStill] = useState(paused)
  useEffect(() => {
    if (!paused) {
      setStill(false)
      void native?.speedUp?.()
      return
    }
    let gone = false
    void (record && native?.slowDown ? native.slowDown() : Promise.resolve()).catch(() => {}).then(() => gone || setStill(true))
    return () => void (gone = true)
  }, [paused])
  return paused && (still || !record || !native?.slowDown)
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
