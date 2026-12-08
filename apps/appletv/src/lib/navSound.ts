import { navTick } from '@lithium/tokens'
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { storage } from './storage'

/**
 * The web's navigation tick (lib/navSound.ts) when focus moves: the same blip, pre-rendered
 * (assets/sounds/tick.wav, made by scripts/assets.mjs). On unless turned off on this device.
 */
const KEY = 'navSound'
let on = true
let player: AudioPlayer | null = null
let last = 0

/** Reads the device's choice and readies the sound (once, at launch). */
export async function loadNavSound() {
  on = (await storage.get(KEY).catch(() => null)) !== 'off'
  try {
    // Mixed with what plays (a video's sound), never interrupting it.
    await setAudioModeAsync({ interruptionMode: 'mixWithOthers' })
    player = createAudioPlayer(require('../../assets/sounds/tick.wav'))
  } catch {
    // No audio here: navigation stays silent.
  }
}

export const navSoundOn = () => on
export async function setNavSound(next: boolean) {
  on = next
  await storage.set(KEY, next ? 'on' : 'off')
  if (next) tick()
}

/** The tick, at most one every 30 ms. */
export function tick() {
  const now = Date.now()
  if (!on || !player || now - last < navTick.minGap) return
  last = now
  void player.seekTo(0)
  player.play()
}
