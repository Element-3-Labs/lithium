import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Location, UNSAFE_LocationContext, useLocation, useMatches, useNavigate, useNavigationType, useOutlet } from 'react-router'
import { goesThrough, LOCK } from '@/hooks/useSwipe'
import { shell } from '@/lib/connection'
import { nativeSlides as nativeShell, onSwipe, slideNatively, type SwipePhase, swipeable } from '@/lib/nativeSlide'
import { type Layer, sliding, stacking, type Step, stepTo } from '@/lib/pageStack'
import { currentIdx, fade, goBack, keptPages, parentOf } from '@/lib/parentPage'
import { scrollsFirst, startsGesture } from '@/hooks/useTrackpad'
import { isPhone } from '@/lib/phone'

/** A kept page: its element (with its own route), the address it shows, and where it was left. */
type Page = { id: number; idx: number | undefined; location: Location; element: ReactNode; y: number; title?: string; rect?: { top: number; left: number; width: number } }

/** A page's slide, as long and with the same curve as the iPhone app's native one (SceneDelegate.swift). */
const slide = () => ({ duration: 350, easing: 'cubic-bezier(0.32,0.72,0,1)' })
/** How far the page underneath sits to the left while another covers it (%). */
const shift = () => -30
/** The strip at the left edge a swipe back starts from. */
const EDGE = 20

/** Kept pages' ids: counted on from the time the app started (a reloaded module mustn't reuse one in use). */
let ids = Math.round(performance.now() * 1000)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** The home-screen app and the phone apps: no browser Back gesture, so the app has its own. */
/** The iPhone app slides natively at phone width; on an iPad, its snapshot would slide the sidebar too. */
const native = () => nativeShell && isPhone()
/** Pages slide at phone width only; wider, a page change cross-fades (lib/nav.tsx). */
const slides = () => isPhone() && !reduced()
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true || !!shell()

/** The page moving over another: opaque, as tall as the screen, its edge shadowed. */
const COVER = { position: 'relative', zIndex: '1', minHeight: '100dvh', background: 'var(--color-background)', boxShadow: '-8px 0 24px rgb(0 0 0 / 0.3)' }

/**
 * Puts `el` where it is on screen, out of the page's flow, so the window can scroll for another page;
 * cut to the screen (scrolled inside to where it was): a sliding page as tall as all its content is one
 * layer iOS can't paint in time (white and black flashes) and runs short of memory for.
 */
function pin(el: HTMLElement, rect: { top: number; left: number; width: number }, z: number) {
  Object.assign(el.style, { position: 'fixed', top: `${Math.max(0, rect.top)}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `calc(100dvh - ${Math.max(0, rect.top)}px)`, overflow: 'hidden', zIndex: String(z) })
  // Scrolled up by the window: as far inside (one pinned already keeps its own).
  if (rect.top < 0) el.scrollTop = -rect.top
}
/** Where `el` shows on screen now. */
const where = (el: HTMLElement) => {
  const box = el.getBoundingClientRect()
  return { top: box.top, left: box.left, width: box.width }
}
const unpin = (el?: HTMLElement | null) => el?.removeAttribute('style')

/** How far two fingers slide sideways on a trackpad before the page changes. */
const SWIPE = 80
/** Whether history has a page ahead (the Navigation API knows; without it, `history.forward()` simply does nothing). */
const canGoForward = () => (window as { navigation?: { canGoForward?: boolean } }).navigation?.canGoForward ?? true

/**
 * The phone's pages, stacked: a page opened from another slides in on top of it, which stays alive
 * (out of sight, still running) so Back shows it at once as it was. Each kept page keeps its own
 * address. In the home-screen app, a drag from the left edge goes back. The window scrolls the
 * shown page; the pages underneath are pinned where they were while they show.
 */
export default function PageStack({ render }: { render: (page: ReactNode) => ReactNode }) {
  const location = useLocation()
  const type = useNavigationType()
  const outlet = useOutlet()
  const handle = useMatches().at(-1)?.handle as { keyByFullPath?: boolean } | undefined
  const page = handle?.keyByFullPath ? location.pathname + location.search : location.pathname

  const [state, setState] = useState<{ stack: Layer<Page>[]; seen: string; step: Step; leaving: Page | null }>(() => ({
    stack: [{ key: location.key, page, data: { id: ids++, idx: currentIdx(), location, element: outlet, y: 0 } }],
    seen: location.key,
    step: null,
    leaving: null,
  }))
  const els = useRef(new Map<number, HTMLElement>())
  /** History entries Back left (ahead of the shown one): Forward to one slides it in again. */
  const ahead = useRef(new Set<string>())
  const [peeking, setPeeking] = useState(false)
  /** Where a swipe back let go: Back slides on from there. */
  const from = useRef(0)
  /** When a touch last started at the left edge (Safari's own swipe back, in a browser tab). */
  const edgeTouch = useRef(-Infinity)

  useLayoutEffect(() => {
    stacking.on = true
    return () => void (stacking.on = false)
  }, [])

  // Touches that start at the very edge: where Safari's own swipe back starts.
  useLayoutEffect(() => {
    const touch = (event: TouchEvent) => void ((event.touches[0]?.clientX ?? EDGE) < 12 && (edgeTouch.current = performance.now()))
    addEventListener('touchstart', touch, { passive: true, capture: true })
    return () => removeEventListener('touchstart', touch, { capture: true })
  }, [])

  // A new address: the stack follows it (while rendering, so the new page shows in this same frame).
  if (state.seen !== location.key) {
    const top = state.stack.at(-1)!
    const box = els.current.get(top.data.id)?.getBoundingClientRect()
    const up = (location.state as { up?: boolean } | null)?.up === true
    // Forward again to a page Back left: it slides in, as when it was opened.
    const forward = type === 'POP' && ahead.current.has(location.key)
    if (type === 'PUSH') ahead.current.clear()
    const next = stepTo(state.stack, { key: location.key, page, data: { id: ids++, idx: currentIdx(), location, element: outlet, y: 0 } }, forward ? 'PUSH' : type, location.pathname, up, isPhone())
    if (next.step === 'back') for (const l of state.stack.slice(state.stack.indexOf(next.under!) + 1)) ahead.current.add(l.key)
    if (next.step === 'push') {
      // The page left keeps where it was scrolled and where it sits.
      next.stack[next.stack.length - 2] = { ...top, data: { ...top.data, y: scrollY, title: document.title, rect: box && { top: box.top, left: box.left, width: box.width } } }
    } else if (next.step === 'back') {
      // The kept page comes back as it was: the same page, at its address.
      const under = next.under!.data
      next.stack[next.stack.length - 1] = { ...next.stack.at(-1)!, data: { ...under, location, element: outlet } }
    } else if (next.step === null && next.stack.length === state.stack.length && top.page === page) {
      // The same page at a new address keeps its React identity.
      next.stack[next.stack.length - 1] = { ...next.stack.at(-1)!, data: { ...next.stack.at(-1)!.data, id: top.data.id } }
    }
    // The page going away slides out from where it is now.
    const leaving = next.step === 'back' || next.step === 'up' ? { ...top.data, rect: box && { top: box.top, left: box.left, width: box.width } } : null
    setState({ stack: next.stack, seen: location.key, step: next.step, leaving })
  }

  const { stack, step, leaving } = state
  // What Back looks for: the pages kept under the shown one, and their history entries.
  useLayoutEffect(() => {
    keptPages.pages = stack.slice(0, -1).map((l) => ({ path: l.data.location.pathname, idx: l.data.idx }))
  }, [stack])
  useLayoutEffect(() => () => void (keptPages.pages = []), [])
  const topId = stack.at(-1)!.data.id
  const underId = stack.at(-2)?.data.id

  useLayoutEffect(() => {
    if (!step) return
    const done = () => {
      els.current.forEach((el) => unpin(el))
      sliding.on = false
      setPeeking(false)
      setState((s) => (s.seen === state.seen ? { ...s, step: null, leaving: null } : s))
    }
    const top = els.current.get(topId)
    if (step === 'push') {
      const under = underId == null ? null : els.current.get(underId)
      const rect = stack.at(-2)?.data.rect
      // A new page starts at the top (the page left keeps its place, pinned while it shows).
      // `void`: in Chrome, `scrollTo` returns a promise, which React would take for the effect's cleanup.
      if (!top || !under || !rect || !slides()) return void (done(), scrollTo(0, 0))
      if (native()) {
        // Slid natively: the page arriving stays out until the screen as it was is captured.
        top.style.display = 'none'
        void slideNatively('push', () => (done(), scrollTo(0, 0)))
        return
      }
      sliding.on = true
      pin(under, rect, 0)
      // Cut to the screen while it slides, as `pin` does (it starts at the top).
      Object.assign(top.style, COVER, { height: '100dvh', overflow: 'hidden' })
      scrollTo(0, 0)
      under.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${shift()}%)` }], slide())
      top.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], slide()).onfinish = done
      return
    }
    // Back: the page left slides out from where it is; the one underneath shows as it was left.
    const out = leaving && els.current.get(leaving.id)
    const swiped = from.current
    from.current = 0
    unpin(top)
    // Kept running, the page doesn't set its title again: it gets back the one it had.
    const title = stack.at(-1)!.data.title
    if (title) document.title = title
    const y = stack.at(-1)!.data.y
    // A native drag back has already slid the page away.
    if (nativeBack.current) {
      nativeBack.current = false
      return void (done(), scrollTo(0, y))
    }
    if (native() && top && out && !swiped && slides()) {
      // Slid natively: the page leaving shows as it was until it's captured.
      top.style.display = 'none'
      void slideNatively('back', () => (done(), scrollTo(0, y)))
      return
    }
    scrollTo(0, y)
    // In a browser tab, Safari's own swipe back has already slid the page away.
    const safari = !standalone() && performance.now() - edgeTouch.current < 1500
    const rect = leaving?.rect
    if (!top || !out || !rect || !slides() || safari) return done()
    // Both pinned while they slide, the window has nothing to scroll: back where it was after.
    sliding.on = true
    pin(top, where(top), 0)
    pin(out, { top: rect.top, left: rect.left - swiped, width: rect.width }, 1)
    // Opaque and shadowed like a page coming in, but pinned (after `pin`, which it would undo).
    Object.assign(out.style, COVER, { position: 'fixed' })
    const at = (swiped / rect.width) * 100
    top.animate([{ transform: `translateX(${shift() * (1 - at / 100)}%)` }, { transform: 'translateX(0)' }], slide())
    out.animate([{ transform: `translateX(${at}%)` }, { transform: 'translateX(100%)' }], slide()).onfinish = () => (done(), scrollTo(0, y))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step
  }, [state.seen, step])

  // The same page at a new address (a filter, a tab) starts at the top, as a new page does.
  useLayoutEffect(() => {
    if (!step && type === 'PUSH') scrollTo(0, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per address
  }, [state.seen])

  // Uncovered by a swipe, the page underneath shows where it was left.
  useLayoutEffect(() => {
    const under = underId == null ? null : els.current.get(underId)
    const rect = stack.at(-2)?.data.rect
    // In the iPhone app the page dragged is a native snapshot: the one underneath simply shows, where it was left.
    if (native()) return void (peeking && scrollTo(0, stack.at(-2)?.data.y ?? 0))
    if (peeking && under && rect) (pin(under, rect, 0), (under.style.transform = `translateX(${shift()}%)`))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the swipe starts
  }, [peeking])

  // A swipe back from the left edge, 1:1 with the finger.
  const drag = useRef<{ id: number; x: number; d: number; v: number; t: number } | null>(null)
  /** The window's scroll when a swipe started: the page pinned meanwhile, it's put back if the swipe springs back. */
  const peekY = useRef(0)
  /** The page follows a swipe back `d` px to the right, the one underneath showing. */
  const follow = (d: number) => {
    const top = els.current.get(topId)
    const under = underId == null ? null : els.current.get(underId)
    if (!peeking) {
      setPeeking(true)
      // Pinned (cut to the screen) while it follows the finger; the window's scroll comes back after.
      peekY.current = scrollY
      sliding.on = true
      if (top) (pin(top, where(top), 1), Object.assign(top.style, COVER, { position: 'fixed' }))
    }
    if (top) top.style.transform = `translateX(${d}px)`
    if (under) under.style.transform = `translateX(${shift() * (1 - d / innerWidth)}%)`
  }
  /** A swipe back let go at `d` px: on to the page above (`back`), else the page springs back. */
  const release = (d: number, v: number, back: () => void) => {
    if (goesThrough(d, v, els.current.get(topId)?.offsetWidth || innerWidth)) {
      from.current = d
      return back()
    }
    const top = els.current.get(topId)
    const under = underId == null ? null : els.current.get(underId)
    under?.animate([{ transform: under.style.transform }, { transform: `translateX(${shift()}%)` }], slide())
    const springs = top?.animate([{ transform: top.style.transform }, { transform: 'translateX(0)' }], slide())
    const still = () => (els.current.forEach((el) => unpin(el)), scrollTo(0, peekY.current), (sliding.on = false), setPeeking(false))
    if (springs) springs.onfinish = still
    else still()
  }
  const swipe = {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || step) return
      drag.current = { id: event.pointerId, x: event.clientX, d: 0, v: 0, t: event.timeStamp }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      const d = Math.max(0, event.clientX - g.x)
      if (event.timeStamp > g.t) g.v = 0.7 * ((d - g.d) / (event.timeStamp - g.t)) + 0.3 * g.v
      g.d = d
      g.t = event.timeStamp
      if (d < LOCK && !peeking) return
      follow(d)
    },
    onPointerUp: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      drag.current = null
      if (!peeking) return
      // The phone's swipe uncovers the page underneath: it goes back to that one.
      release(g.d, event.timeStamp - g.t > 100 ? 0 : g.v, () => history.back())
    },
  }

  // A trackpad's two-finger swipe to the right: Back to the page above; to the left: forward again
  // (the page changes as a link's does, with a cross-fade).
  const navigate = useNavigate()
  const pad = useRef<{ d: number; forward: boolean; done?: boolean } | null>(null)
  const onWheel = useRef<(event: WheelEvent) => void>(undefined)
  onWheel.current = (event) => {
    if (event.ctrlKey) return
    if (startsGesture(event)) {
      pad.current = null
      const target = event.target as Element | null
      // Sideways, not where something has swipes of its own (the music bar, a player, a dialog).
      if (step || !event.deltaX || Math.abs(event.deltaX) < 2 * Math.abs(event.deltaY) || target?.closest?.('[role="dialog"], [data-swipes], input[type="range"]')) return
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
    if (p.forward) fade(() => history.forward())
    else goBack(location.pathname, navigate)
  }
  useEffect(() => {
    const listener = (event: WheelEvent) => onWheel.current?.(event)
    addEventListener('wheel', listener, { passive: false })
    return () => removeEventListener('wheel', listener)
  }, [])
  const cancel = () => {
    drag.current = null
    els.current.forEach((el) => unpin(el))
    if (peeking) scrollTo(0, peekY.current)
    sliding.on = false
    setPeeking(false)
  }

  // The iPhone app's drag back from the left edge (nativeSlide.ts): the page follows the finger natively,
  // while the web view shows the page underneath; let go, it goes back, or shows the page again.
  const nativeBack = useRef(false)
  const onNative = useRef<(phase: SwipePhase) => void>(undefined)
  onNative.current = (phase) => {
    const top = els.current.get(topId)
    if (phase === 'began') {
      if (stack.length < 2 || step) return
      peekY.current = scrollY
      if (top) top.style.display = 'none'
      return setPeeking(true)
    }
    if (phase === 'ended') {
      nativeBack.current = true
      return history.back()
    }
    unpin(top)
    setPeeking(false)
    scrollTo(0, peekY.current)
  }
  useEffect(() => (nativeShell ? onSwipe((phase) => onNative.current?.(phase)) : undefined), [])
  useEffect(() => {
    if (native()) swipeable(stack.length > 1 && !step)
  }, [stack.length, step])

  // The page underneath shows while it's uncovered: during a slide or a swipe back.
  const shown = (id: number) => id === topId || id === leaving?.id || (id === underId && (step === 'push' || peeking))
  // The shown page first: what looks for the page's first tile or control finds it, not a kept one's
  // (pinned while they show, the pages' order on screen doesn't follow their order in the page).
  const kept = stack.map((l) => l.data).reverse()
  const layers = leaving ? [kept[0]!, leaving, ...kept.slice(1)] : kept
  return (
    <>
      {layers.map((p) => (
        <UNSAFE_LocationContext.Provider key={p.id} value={{ location: p.location, navigationType: type }}>
          <div
              ref={(el) => void (el ? els.current.set(p.id, el) : els.current.delete(p.id))}
              data-page
              data-page-top={p.id === topId ? '' : undefined}
              // The address it shows: what e2e scripts wait for before looking in the page.
              data-path={p.location.pathname}
              inert={p.id !== topId}
              aria-hidden={p.id !== topId || undefined}
              // Out of sight but still mounted and running (styles.css `[data-kept]`).
              data-kept={shown(p.id) ? undefined : ''}
            >
              {render(p.element)}
            </div>
        </UNSAFE_LocationContext.Provider>
      ))}
      {stack.length > 1 && standalone() && !native() && (
        <div aria-hidden className="fixed inset-y-0 left-0 z-10 touch-none" style={{ width: EDGE }} {...swipe} onPointerCancel={cancel} />
      )}
    </>
  )
}
