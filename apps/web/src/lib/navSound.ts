import { createStore } from './store'

/** A soft tick when focus moves with the keys or a remote (TV menus do it); on unless turned off on this device. */
const KEY = 'lithium-nav-sound'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}
export const navSound = createStore(read())
export function setNavSound(on: boolean) {
  navSound.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
  if (on) tick()
}

let context: AudioContext | null = null
let last = 0

/** The tick: a short, quiet blip made on the spot (no file to load); at most one every 30 ms. */
export function tick() {
  if (!navSound.get() || typeof AudioContext === 'undefined') return
  const now = performance.now()
  if (now - last < 30) return
  last = now
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume()
    const at = context.currentTime
    const tone = context.createOscillator()
    const level = context.createGain()
    tone.type = 'sine'
    tone.frequency.setValueAtTime(1400, at)
    tone.frequency.exponentialRampToValueAtTime(900, at + 0.04)
    level.gain.setValueAtTime(0.0001, at)
    level.gain.exponentialRampToValueAtTime(0.06, at + 0.004)
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.05)
    tone.connect(level).connect(context.destination)
    tone.start(at)
    tone.stop(at + 0.06)
  } catch {
    // No audio here: navigation stays silent.
  }
}
