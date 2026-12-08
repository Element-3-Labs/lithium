import { useEffect, useState } from 'react'

/** Below this, the bar always shows; smaller moves than `JITTER` change nothing (trackpad bounce). */
const TOP = 64
const JITTER = 6

/** Whether a bar hides after the page moved from `last` to `y` (scroll positions). */
export function hiddenAfter(hidden: boolean, last: number, y: number): boolean {
  if (y < TOP) return false
  if (Math.abs(y - last) < JITTER) return hidden
  return y > last
}

/** A bar that slides away while the page scrolls down and comes back as soon as it scrolls up. */
export function useHideOnScroll(): boolean {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    let last = scrollY
    let now = false
    const onScroll = () => {
      now = hiddenAfter(now, last, scrollY)
      if (Math.abs(scrollY - last) >= JITTER || scrollY < TOP) last = scrollY
      setHidden(now)
    }
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])
  return hidden
}
