import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { useTrackpadSwipe } from '../src/hooks/useTrackpad'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A box with `on`'s swipes; `wheel` sends one wheel event at `t` ms. */
function box(on: Parameters<typeof useTrackpadSwipe>[1]) {
  function Box() {
    const ref = useRef<HTMLDivElement>(null)
    useTrackpadSwipe(ref, on)
    return <div ref={ref} id="box" />
  }
  const host = document.createElement('div')
  document.body.append(host)
  act(() => createRoot(host).render(<Box />))
  const el = host.querySelector('#box')!
  return (deltaX: number, deltaY: number, t: number) => {
    const event = new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'timeStamp', { value: t })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }
}

describe('useTrackpadSwipe', () => {
  it('fires once per swipe, the way the fingers go, and keeps its momentum from the page', () => {
    const left = vi.fn()
    const wheel = box({ left })
    wheel(30, 0, 1000)
    expect(left).not.toHaveBeenCalled()
    expect(wheel(30, 0, 1010)).toBe(true)
    expect(left).toHaveBeenCalledTimes(1)
    // Momentum, no pause: the same swipe.
    expect(wheel(40, 0, 1020)).toBe(true)
    expect(left).toHaveBeenCalledTimes(1)
    // After a pause, a new swipe.
    wheel(40, 0, 2000)
    wheel(40, 0, 2010)
    expect(left).toHaveBeenCalledTimes(2)
  })

  it('leaves the ways it has no use for to the page', () => {
    const left = vi.fn()
    const wheel = box({ left })
    wheel(0, 40, 5000)
    expect(wheel(0, 40, 5010)).toBe(false)
    expect(left).not.toHaveBeenCalled()
  })
})
