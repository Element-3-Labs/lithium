import { useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { sliding, stacking } from '@/lib/pageStack'
import { remember } from '@/lib/remember'
import { entryKey, sessionMap } from '@/lib/sessionMap'
import { scrollPageTo } from '@/lib/smoothScroll'

/** How long Back waits for a page to grow (its content loads after it shows) before giving up. */
const WAIT_MS = 3000
/** Frames (about half a second) the page's height holds before it's taken as settled. */
const STILL_FRAMES = 30

/** Scroll position per history entry (its key outlives a reload, in history.state). */
const positions = sessionMap('lithium.scroll', (v): v is number => typeof v === 'number' && Number.isFinite(v))

/**
 * Back and Forward return to where each page was scrolled, after a reload too; a new page starts at the top.
 */
export function useScrollMemory() {
  const location = useLocation()
  const type = useNavigationType()
  const on = remember.use().scroll

  // The browser's own restoring would jump before the page has its content.
  useEffect(() => {
    if (!('scrollRestoration' in history)) return
    history.scrollRestoration = 'manual'
    return () => void (history.scrollRestoration = 'auto')
  }, [])

  useLayoutEffect(() => {
    // The phone's page stack keeps each page, scrolled where it was (a second restore raced it).
    if (stacking.on) return
    const key = entryKey(location.key)
    const note = () => void (sliding.on || positions.set(key, scrollY))
    const y = positions.get(key)
    let frame = 0
    const quit = () => cancelAnimationFrame(frame)
    if (type === 'PUSH') scrollPageTo(0)
    else if (type === 'POP' && on && y) {
      const until = performance.now() + WAIT_MS
      let height = 0
      let still = 0
      // As far as the page goes, each frame (long lists grow as they're scrolled), until the page
      // stops changing: rows loading above would otherwise push it down (the browser's scroll anchoring).
      const step = () => {
        const page = document.documentElement.scrollHeight
        still = page === height ? still + 1 : 0
        height = page
        scrollPageTo(Math.min(y, page - innerHeight))
        if ((page - innerHeight < y || still < STILL_FRAMES) && performance.now() < until) frame = requestAnimationFrame(step)
      }
      step()
    }
    // The person scrolls or moves on: their choice wins.
    const own = { passive: true } as const
    addEventListener('scroll', note, own)
    addEventListener('wheel', quit, own)
    addEventListener('touchstart', quit, own)
    addEventListener('keydown', quit)
    return () => {
      quit()
      removeEventListener('scroll', note)
      removeEventListener('wheel', quit)
      removeEventListener('touchstart', quit)
      removeEventListener('keydown', quit)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, as it arrives
  }, [location.key])
}
