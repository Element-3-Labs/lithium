import { appleMobile } from './capabilities'
import { attached, bassLevel, listenBass, listenSound, soundBands } from './equalizer'
import { canHearNative, nativeAudio, nativeBass, nativeSound } from './nativeAudio'
import { createStore } from './store'

/** The full player's cover moving with the bass ("React to the music"): off unless turned on on this device. */
const KEY = 'lithium-membrane'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}
export const membrane = createStore(read())
export function setMembrane(on: boolean) {
  membrane.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}

/**
 * Whether `element`'s bass can be heard here, without listening yet: the app's own player (not HLS),
 * or Web Audio (not on an iPhone or iPad, where it stops when the screen locks, nor Safari's own HLS).
 */
export function canHearBass(element: HTMLMediaElement): boolean {
  if (nativeAudio) return canHearNative(element)
  return attached(element) || (typeof AudioContext !== 'undefined' && !appleMobile && !element.currentSrc.includes('.m3u8'))
}

/** Listens to `element`'s bass: its level now (null: none comes), until `stop`. Null where it can't be heard. */
export function hearBass(element: HTMLMediaElement): { level: () => number | null; stop: () => void } | null {
  if (nativeAudio) return nativeBass(element)
  // The Web Audio branch stays once built (an element stays routed): reading it is what costs.
  return listenBass(element) ? { level: () => bassLevel(element), stop: () => {} } : null
}

/** Listens to all of `element`'s sound, for the spectrum: its bands now (null: none come), until `stop`. Null where it can't be heard. */
export function hearSpectrum(element: HTMLMediaElement): { bands: () => number[] | null; stop: () => void } | null {
  if (!canHearBass(element)) return null
  if (nativeAudio) return nativeSound(element)
  return listenSound(element) ? { bands: () => soundBands(element), stop: () => {} } : null
}
