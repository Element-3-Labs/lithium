import { fadeGain } from '@/lib/crossfade'

/**
 * Fades out an outgoing song's element over `seconds` while the next one fades in, then lets it go
 * (`done`: stop its session, say how far it got). The element moves to the page body so it keeps
 * playing after its player is gone.
 */
export function fadeOut(element: HTMLMediaElement, seconds: number, done: () => void) {
  const from = element.volume
  const started = performance.now()
  element.dataset.fading = '1'
  // Moved now (in the same task, so it doesn't pause): its player's bar is about to go.
  element.hidden = true
  document.body.append(element)
  const finish = () => {
    clearInterval(timer)
    element.pause()
    element.removeAttribute('src')
    element.load()
    element.remove()
    done()
  }
  const timer = setInterval(() => {
    const progress = (performance.now() - started) / (seconds * 1000)
    if (progress >= 1 || element.ended) return finish()
    element.volume = from * fadeGain(1 - progress)
  }, 50)
}

/** Raises a song's element from silence to `to` over `seconds`. */
export function fadeIn(element: HTMLMediaElement, seconds: number, to: () => number) {
  const started = performance.now()
  element.volume = 0
  const timer = setInterval(() => {
    const progress = (performance.now() - started) / (seconds * 1000)
    element.volume = to() * fadeGain(progress)
    if (progress >= 1) clearInterval(timer)
  }, 50)
  return () => clearInterval(timer)
}
