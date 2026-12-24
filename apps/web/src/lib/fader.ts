import { giveAudio } from '@/lib/audioPool'
import { fadeGain } from '@/lib/crossfade'
import { setVolume, volumeOf } from '@/lib/equalizer'

/**
 * Fades out an outgoing song's element over `seconds` while the next one fades in, then lets it go
 * (`done`: stop its session, say how far it got). The element moves to the page body so it keeps
 * playing after its player is gone.
 */
export function fadeOut(element: HTMLMediaElement, seconds: number, done: () => void) {
  const from = volumeOf(element)
  const started = performance.now()
  // It overlaps only the song taking over from it (see `onePlaying`).
  element.dataset.fading = '1'
  // Moved now (in the same task, so it doesn't pause): its player's bar is about to go.
  element.hidden = true
  document.body.append(element)
  const finish = () => {
    clearInterval(timer)
    giveAudio(element)
    done()
  }
  const timer = setInterval(() => {
    const progress = (performance.now() - started) / (seconds * 1000)
    // Done, ended, or paused because something else started.
    if (progress >= 1 || element.ended || element.paused) return finish()
    // Through its chain when routed (equalizer, the cover's bass): WebKit ignores its own volume there.
    setVolume(element, from * fadeGain(1 - progress))
  }, 50)
}

/** Raises a song's element from silence to `to` over `seconds`. */
export function fadeIn(element: HTMLMediaElement, seconds: number, to: () => number) {
  const started = performance.now()
  setVolume(element, 0)
  const timer = setInterval(() => {
    const progress = (performance.now() - started) / (seconds * 1000)
    setVolume(element, to() * fadeGain(progress))
    if (progress >= 1) clearInterval(timer)
  }, 50)
  return () => clearInterval(timer)
}

/**
 * Fades out a video's sound over its last `seconds` while the next video's rises under it. Its
 * picture stays above everything until it ends (the next one shows then, as far in as its sound),
 * then it goes and `done` runs (stop its session).
 */
export function fadeOutVideo(element: HTMLVideoElement, seconds: number, done: () => void) {
  const from = element.volume
  const started = performance.now()
  // It overlaps only the video taking over from it (see `onePlaying`).
  element.dataset.fading = '1'
  const layer = document.createElement('div')
  layer.className = 'pointer-events-none fixed inset-0 z-[60] overflow-hidden bg-black'
  // Where its picture is: full screen, or small in the bar (a minimized queue video).
  const box = element.parentElement?.getBoundingClientRect()
  if (box) Object.assign(layer.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, borderRadius: getComputedStyle(element.parentElement!).borderRadius })
  layer.setAttribute('aria-hidden', 'true')
  layer.dataset.videoFading = ''
  // Moved now (in the same task, so it doesn't pause): its player is about to go.
  layer.append(element)
  document.body.append(layer)
  const finish = () => {
    clearInterval(timer)
    element.pause()
    element.removeAttribute('src')
    element.load()
    layer.remove()
    done()
  }
  // A moment past the fade at most: an end the element never reports doesn't keep its picture.
  const timer = setInterval(() => {
    const progress = (performance.now() - started) / (seconds * 1000)
    if (progress >= 1.5 || element.ended || element.paused) return finish()
    element.volume = from * fadeGain(1 - Math.min(1, progress))
  }, 50)
}
