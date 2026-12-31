import { endGlide, leaveGlide, trackGlide } from '@lithium/core'
import { useCallback, useLayoutEffect, useReducer } from 'react'

/** What tells a bar's songs apart (`song`), and that bar from the others (`place`). */
export type Glide = { place: string; song: string | number }

/** Where to draw a seekbar that is at `fraction`: at another song it goes there from where it was (core `trackGlide.ts`). Without a `glide`, or under reduced motion, it's there at once. */
export function useTrackGlide(glide: Glide | undefined, fraction: number) {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const { place, song } = glide ?? {}
  // Read as it's drawn: the bar must never show where the new song is before it goes there.
  const { at, moving } = place != null && song != null && !matchMedia('(prefers-reduced-motion: reduce)').matches ? trackGlide(place, song, fraction, performance.now()) : { at: fraction, moving: false }
  useLayoutEffect(() => {
    if (!moving) return
    const frame = requestAnimationFrame(redraw)
    return () => cancelAnimationFrame(frame)
  })
  useLayoutEffect(() => {
    if (place == null) return
    leaveGlide(place, undefined)
    return () => leaveGlide(place, performance.now())
  }, [place])
  const stop = useCallback(() => void (place != null && endGlide(place)), [place])
  return { at, moving, stop }
}
