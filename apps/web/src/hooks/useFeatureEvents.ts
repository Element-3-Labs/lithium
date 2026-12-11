import { useRef } from 'react'

/**
 * The events that feature a tile (its colours and backdrop on the page, `useFocusArtwork`): focus,
 * and the mouse moving onto it, not the page scrolling under a still pointer (WebKit reports that
 * as a move of 0), which would otherwise swap them for every tile it passes. `feature(false)` when
 * it goes.
 */
export function useFeatureEvents(feature: ((on: boolean) => void) | undefined) {
  const hovered = useRef(false)
  return {
    // Keys and the D-pad only: a tap, or a menu giving the focus back after "Play next", doesn't retint the page.
    onFocus: (event: React.FocusEvent) => (event.target as Element).matches(':focus-visible') && feature?.(true),
    onPointerMove: (event: React.PointerEvent) => {
      if (event.pointerType !== 'mouse' || hovered.current || (!event.movementX && !event.movementY)) return
      hovered.current = true
      feature?.(true)
    },
    onBlur: () => feature?.(false),
    onMouseLeave: () => {
      if (!hovered.current) return
      hovered.current = false
      feature?.(false)
    },
  }
}
