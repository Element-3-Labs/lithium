import { VINYL_SPIN_UP } from '@lithium/core'
import { addPlatter } from './equalizer'
import { nativeAudio, nativeRecord, pauseSlowly } from './nativeAudio'
import type { PlatterCommand } from './platterWorklet'

/**
 * The sound of a record that stops and starts again, while the full player shows "Vinyl": the song slows down with the record as
 * it's paused, and gathers speed with it as it plays again.
 * In the iPhone app, which plays the song itself, the app does the same (`Platter` in SceneDelegate.swift).
 */

type Deck = { node: AudioWorkletNode; /** Slowing down, the element not paused yet: what lets go of that. */ slowing: (() => void) | null; /** Paused, not a song that just begins. */ stopped: boolean }
const decks = new WeakMap<HTMLMediaElement, Deck>()
/** The song on the record that shows. */
let shown: HTMLMediaElement | null = null
const tell = (deck: Deck, command: PlatterCommand) => deck.node.port.postMessage(command)
const turns = (element: HTMLMediaElement) => shown === element && !matchMedia('(prefers-reduced-motion: reduce)').matches

/** `element`'s song is the one on the record, until the returned function is called. */
export function onRecord(element: HTMLMediaElement): () => void {
  shown = element
  if (nativeAudio) {
    const off = turns(element) ? nativeRecord(element) : () => {}
    return () => {
      off()
      if (shown === element) shown = null
    }
  }
  const add = async () => {
    // Played by Safari itself (HLS): it can't be heard here.
    if (element.currentSrc.includes('.m3u8')) return
    const node = await addPlatter(element, VINYL_SPIN_UP / 1000)
    if (!node || decks.has(element)) return
    const deck: Deck = { node, slowing: null, stopped: element.paused && element.currentTime > 0 }
    decks.set(element, deck)
    node.port.onmessage = () => deck.slowing && element.pause()
    element.addEventListener('pause', () => {
      // Paused some other way: silent at once, as anywhere else.
      if (!deck.slowing) tell(deck, 'reset')
      deck.slowing?.()
      deck.stopped = !element.ended
    })
    element.addEventListener('play', () => {
      tell(deck, deck.stopped && turns(element) ? 'start-stopped' : 'reset')
      deck.stopped = false
    })
    // Another place in the song, or another song: nothing is left of the one before.
    element.addEventListener('seeking', () => (tell(deck, 'reset'), deck.slowing && element.pause()))
    element.addEventListener('emptied', () => {
      tell(deck, 'reset')
      deck.slowing?.()
      deck.stopped = false
    })
  }
  // Its address may only be known (HLS or not) once it loads.
  if (element.readyState) void add()
  else element.addEventListener('loadedmetadata', add, { once: true })
  return () => {
    element.removeEventListener('loadedmetadata', add)
    if (shown === element) shown = null
  }
}

/** Pauses `element` as a record stops: it goes on for a moment, slowing down. False when it isn't on the record: pause it. */
export function slowDown(element: HTMLMediaElement): boolean {
  if (nativeAudio && turns(element)) {
    pauseSlowly(element)
    return true
  }
  const deck = decks.get(element)
  if (!deck || !turns(element) || deck.node.context.state !== 'running') return false
  // The audio thread says when; should it stop meanwhile, the song is paused all the same.
  const late = setTimeout(() => element.pause(), VINYL_SPIN_UP)
  deck.slowing = () => {
    clearTimeout(late)
    deck.slowing = null
  }
  tell(deck, 'slow')
  return true
}

/** Whether `element` is slowing down to its pause: it's as good as paused. */
export const slowing = (element: HTMLMediaElement) => !!decks.get(element)?.slowing

/** Plays on an element that was slowing down, from the speed it's at. */
export function speedUp(element: HTMLMediaElement) {
  const deck = decks.get(element)
  if (!deck?.slowing) return
  deck.slowing()
  tell(deck, 'start')
}
