/**
 * Audio elements allowed to play: Safari and the desktop app's web view let an element start with
 * sound only once it has played from a click or a key press. Songs prepared ahead get their element
 * in the background, so the elements are unlocked together on the person's first click or key
 * (a few milliseconds of silence each) and lent out from here.
 */

import { setVolume, wakeAudio } from '@/lib/equalizer'
import { nativeAudio, playInApp } from '@/lib/nativeAudio'
import { ignoreWhen, somethingPlays, track, untrack } from '@/lib/onePlaying'

/** Current, next, previous, one fading out, and a spare. */
const SIZE = 5
/** 25 ms of silence (8 kHz mono 16-bit WAV), as a blob: URL (the desktop's CSP allows blob: media, not data:). */
let silence = ''
function silenceUrl() {
  const wav = atob(`UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YZAB${'A'.repeat(536)}`)
  silence ||= URL.createObjectURL(new Blob([Uint8Array.from(wav, (c) => c.charCodeAt(0))], { type: 'audio/wav' }))
  return silence
}

const free: HTMLAudioElement[] = []
const unlocked = new WeakSet<HTMLMediaElement>()

function make(): HTMLAudioElement {
  const element = playInApp(new Audio())
  element.crossOrigin = 'anonymous'
  element.preload = 'auto'
  // One thing at a time, even out of the page (see `onePlaying`).
  track(element)
  return element
}

// A free element playing is only being unlocked (silence): it pauses nothing.
ignoreWhen((media) => free.includes(media as HTMLAudioElement))

/** From inside a click or a key press: fills the pool and unlocks the elements not unlocked yet. */
function unlock() {
  // Played by the app: nothing to unlock.
  if (nativeAudio) return
  wakeAudio()
  // Not while something plays: the system (macOS, iOS) takes the last element that played for the one
  // playing, and says it's paused, on the lock screen, in Control Center and to a Bluetooth speaker,
  // for as long as the song goes on. The elements unlocked before it started are enough for what follows.
  if (somethingPlays()) return
  while (free.length < SIZE) free.push(make())
  for (const element of free) {
    if (unlocked.has(element)) continue
    unlocked.add(element)
    element.src = silenceUrl()
    element.muted = false
    void element
      .play()
      .catch(() => {})
      .finally(() => {
        // Still free (not lent meanwhile): stopped and emptied for its next song.
        if (free.includes(element)) {
          element.pause()
          element.removeAttribute('src')
          element.load()
        }
      })
  }
}

if (typeof window !== 'undefined') {
  for (const event of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(event, unlock, { capture: true, passive: true })
}

/**
 * Stops and empties `element`, touching nothing that's already so: on iPhone and iPad a `pause()`,
 * even of a stopped element, says on the lock screen and in CarPlay that the playing song is paused.
 */
function empty(element: HTMLMediaElement) {
  if (!element.paused) element.pause()
  if (!element.hasAttribute('src')) return
  element.removeAttribute('src')
  element.load()
}

/** An element to play a song in: an unlocked one when there is one, else a new one. */
export function takeAudio(): HTMLAudioElement {
  const element = free.pop()
  if (!element) return make()
  // Its silent unlock may still be playing (iOS starts audio slowly): lent stopped, so no `play` or
  // `ended` of the silence reaches its song's player, which would start a song restored paused.
  empty(element)
  return element
}

/** Gives an element back once its song is done (emptied first). */
export function giveAudio(element: HTMLMediaElement) {
  empty(element)
  setVolume(element, 1)
  element.muted = false
  delete element.dataset.fading
  element.hidden = false
  element.remove()
  if (element instanceof HTMLAudioElement && free.length < SIZE && !free.includes(element)) free.push(element)
  else untrack(element)
}
