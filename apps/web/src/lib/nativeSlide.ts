import { type PluginListenerHandle, registerPlugin } from '@capacitor/core'
import { shell } from './connection'

type PageSlidePlugin = {
  /** Puts a snapshot of the screen over the web view. */
  cover(): Promise<void>
  /** Slides the page now shown in over it (`push`), or the snapshot's page away (`back`), between `top` and `bottom`. */
  play(options: { kind: 'push' | 'back'; top: number; bottom: number }): Promise<void>
  /** Whether a drag from the left edge goes back now (the page follows the finger natively, down to `bottom`). */
  swipeable(options: { on: boolean; bottom: number }): Promise<void>
  addListener(event: 'swipe', listener: (event: { phase: SwipePhase }) => void): Promise<PluginListenerHandle>
}

/** A drag back from the left edge: it starts, goes through (the app goes back), or springs back. */
export type SwipePhase = 'began' | 'ended' | 'cancelled'

/** The iPhone app's page slides, played natively (apps/ios SceneDelegate.swift `PageSlidePlugin`). */
const plugin = shell()?.platform === 'ios' ? registerPlugin<PageSlidePlugin>('PageSlide') : null
export const nativeSlides = !!plugin

/** Where pages show: above the bars docked at the bottom (`data-bottom-bar`), which stay still while pages slide. */
const pageArea = () => ({ top: 0, bottom: Math.min(innerHeight, ...[...document.querySelectorAll('[data-bottom-bar]')].map((el) => el.getBoundingClientRect().top).filter((top) => top > 0)) })

/**
 * Captures the screen as it is, runs `swap` (the next page shows, under the capture), then slides natively.
 * `swap` runs even if the app has no native slides or the capture fails.
 */
export async function slideNatively(kind: 'push' | 'back', swap: () => void) {
  await plugin?.cover().catch(() => {})
  swap()
  if (!plugin) return
  // Two frames: the page swapped in is drawn before the slide captures it.
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  await plugin.play({ kind, ...pageArea() }).catch(() => {})
}

/** Lets a drag from the left edge go back, natively (`on`), or not. */
export const swipeable = (on: boolean) => void plugin?.swipeable({ on, bottom: pageArea().bottom }).catch(() => {})

/** Follows the native drags back; returns the function that stops. */
export function onSwipe(listener: (phase: SwipePhase) => void): () => void {
  const handle = plugin?.addListener('swipe', ({ phase }) => listener(phase))
  return () => void handle?.then((h) => h.remove())
}
