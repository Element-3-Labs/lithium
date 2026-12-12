import { registerPlugin } from '@capacitor/core'
import { shell } from './connection'

type PageSlidePlugin = {
  /** Puts a snapshot of the screen over the web view. */
  cover(): Promise<void>
  /** Slides the page now shown in over it (`push`), or the snapshot's page away (`back`), between `top` and `bottom`. */
  play(options: { kind: 'push' | 'back'; top: number; bottom: number }): Promise<void>
}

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
