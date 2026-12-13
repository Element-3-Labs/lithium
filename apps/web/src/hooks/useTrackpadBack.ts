import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { sliding } from '@/lib/pageStack'
import { goBack, parentOf } from '@/lib/parentPage'
import { scrollsFirst, startsGesture } from './useTrackpad'

/** How far two fingers slide sideways on a trackpad before the page changes. */
const SWIPE = 80
/** Whether history has a page ahead (the Navigation API knows; without it, `history.forward()` simply does nothing). */
const canGoForward = () => (window as { navigation?: { canGoForward?: boolean } }).navigation?.canGoForward ?? true

/**
 * A trackpad's two-finger swipe to the right: Back to the page above; to the left: forward again
 * (pages change at once, as links do). At every width, whether pages are stacked or not.
 */
export function useTrackpadBack() {
  const location = useLocation()
  const navigate = useNavigate()
  const pad = useRef<{ d: number; forward: boolean; done?: boolean } | null>(null)
  const onWheel = useRef<(event: WheelEvent) => void>(undefined)
  onWheel.current = (event) => {
    if (event.ctrlKey) return
    if (startsGesture(event)) {
      pad.current = null
      const target = event.target as Element | null
      // Sideways, not where something has swipes of its own (the music bar, a player, a dialog), nor while a page slides.
      if (sliding.on || !event.deltaX || Math.abs(event.deltaX) < 2 * Math.abs(event.deltaY) || target?.closest?.('[role="dialog"], [data-swipes], input[type="range"]')) return
      // Fingers moving right go back (to the page above), left go forward again; a row that scrolls that way scrolls first.
      const forward = event.deltaX > 0
      if (scrollsFirst(target, null, forward ? 'left' : 'right')) return
      if (forward ? !canGoForward() : !parentOf(location.pathname)) return
      pad.current = { d: 0, forward }
    }
    const p = pad.current
    if (!p) return
    event.preventDefault()
    if (p.done) return
    p.d += p.forward ? event.deltaX : -event.deltaX
    if (p.d < SWIPE) return
    p.done = true
    if (p.forward) history.forward()
    else goBack(location.pathname, navigate)
  }
  useEffect(() => {
    const listener = (event: WheelEvent) => onWheel.current?.(event)
    addEventListener('wheel', listener, { passive: false })
    return () => removeEventListener('wheel', listener)
  }, [])
}
