import { appleMobile } from './capabilities'
import { attached, bassLevel, listenBass, listenSound, soundBands } from './equalizer'
import { canHearNative, nativeAudio, nativeBass, nativeSound } from './nativeAudio'
import { createStore } from './store'

/** A switch kept on this device, and what sets it; `initial` until it's used. */
function kept(key: string, initial: boolean) {
  let was: string | null = null
  try {
    was = localStorage.getItem(key)
  } catch {
    // Storage off: as if never used.
  }
  const store = createStore(was ? was === 'on' : initial)
  const set = (on: boolean) => {
    store.set(on)
    try {
      localStorage.setItem(key, on ? 'on' : 'off')
    } catch {
      // Storage off: the choice lasts until the page reloads.
    }
  }
  return [store, set] as const
}

/** "React to the music" in the full player, for the covers, which move with the bass: off unless turned on on this device. */
export const [membrane, setMembrane] = kept('lithium-membrane', false)
/** The same for the caged logo, which the drums throw at the walls: on unless turned off on this device. */
export const [logoReacts, setLogoReacts] = kept('lithium-logo-reacts', true)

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
