import { endGlide, leaveGlide, trackGlide } from '@lithium/core'
import { useCallback, useLayoutEffect, useReducer } from 'react'
import { useReducedMotion } from 'react-native-reanimated'

/** What tells a bar's songs apart (`song`), and that bar from the others (`place`). */
export type Glide = { place: string; song: string | number }

/** Where to draw a seekbar that is at `fraction` (web hooks/useTrackGlide.ts). */
export function useTrackGlide(glide: Glide | undefined, fraction: number) {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const still = useReducedMotion()
  const { place, song } = glide ?? {}
  const { at, moving } = place != null && song != null && !still ? trackGlide(place, song, fraction, performance.now()) : { at: fraction, moving: false }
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
  return { at, stop }
}
