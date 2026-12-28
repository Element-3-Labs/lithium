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

/** How long a sleeping context may take to wake before its tick is dropped: a late tick is worse than none. */
const WAKE_MS = 120

function blip(audio: AudioContext) {
  const at = audio.currentTime
  const tone = audio.createOscillator()
  const level = audio.createGain()
  tone.type = 'sine'
  tone.frequency.setValueAtTime(1400, at)
  tone.frequency.exponentialRampToValueAtTime(900, at + 0.04)
  level.gain.setValueAtTime(0.0001, at)
  level.gain.exponentialRampToValueAtTime(0.06, at + 0.004)
  level.gain.exponentialRampToValueAtTime(0.0001, at + 0.05)
  tone.connect(level).connect(audio.destination)
  // Finished nodes leave the graph: WebKit keeps connected ones, and a growing graph lags.
  tone.onended = () => level.disconnect()
  tone.start(at)
  tone.stop(at + 0.06)
}

/**
 * How long after the last tick its context is suspended: left running in a hidden window that macOS
 * freezes, it would silence the music too (see `restSoon` in `equalizer`).
 */
const REST_MS = 30_000
let restTimer: ReturnType<typeof setTimeout> | undefined

/** The tick: a short, quiet blip made on the spot (no file to load); at most one every 30 ms. */
export function tick() {
  if (!navSound.get() || typeof AudioContext === 'undefined') return
  const now = performance.now()
  if (now - last < 30) return
  last = now
  try {
    const audio = (context ??= new AudioContext())
    clearTimeout(restTimer)
    restTimer = setTimeout(() => void audio.suspend().catch(() => {}), REST_MS)
    if (audio.state === 'running') return blip(audio)
    // Suspended or interrupted (WebKit): its clock is stopped, so wait for it, and drop the tick if it's slow.
    void audio.resume().then(
      () => performance.now() - now < WAKE_MS && blip(audio),
      () => {},
    )
  } catch {
    // No audio here: navigation stays silent.
  }
}

// A hot reload makes a new module: the old one's context would stay open.
import.meta.hot?.dispose(() => void context?.close())
