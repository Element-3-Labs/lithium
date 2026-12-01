import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLongPress, LONG_PRESS, longPressHandlers } from '../src/lib/longPress'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createLongPress', () => {
  it('a short press is short and opens nothing', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    vi.advanceTimersByTime(LONG_PRESS - 1)
    expect(press.end()).toBe('short')
    vi.advanceTimersByTime(LONG_PRESS)
    expect(onLong).not.toHaveBeenCalled()
  })

  it('a held press opens once, and its release is long', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    press.start() // auto-repeat
    vi.advanceTimersByTime(LONG_PRESS)
    expect(onLong).toHaveBeenCalledTimes(1)
    expect(press.end()).toBe('long')
    expect(press.end()).toBe('none')
  })

  it('cancelled (scrolling) is neither', () => {
    const onLong = vi.fn()
    const press = createLongPress(onLong)
    press.start()
    press.cancel()
    vi.advanceTimersByTime(LONG_PRESS)
    expect(onLong).not.toHaveBeenCalled()
    expect(press.end()).toBe('none')
  })
})

/** A button and a link with the handlers, recording menus and clicks. */
function setup(tag: 'button' | 'a') {
  const element = document.createElement(tag)
  document.body.append(element)
  const menus: Event[] = []
  const clicks = vi.fn()
  element.addEventListener('contextmenu', (e) => menus.push(e))
  element.addEventListener('click', clicks)
  const handlers = longPressHandlers()
  const key = (type: 'onKeyDown' | 'onKeyUp', key: string, extra: { repeat?: boolean; shiftKey?: boolean } = {}) => {
    const event = { key, repeat: false, shiftKey: false, ...extra, target: element, currentTarget: element, preventDefault: vi.fn() }
    handlers[type](event as never)
    return event
  }
  return { element, menus, clicks, key }
}

describe('longPressHandlers keys', () => {
  it('Enter held opens the menu, anchored, and its release does nothing more', () => {
    const { menus, clicks, key } = setup('a')
    expect(key('onKeyDown', 'Enter').preventDefault).toHaveBeenCalled()
    vi.advanceTimersByTime(LONG_PRESS)
    expect(menus).toHaveLength(1)
    key('onKeyUp', 'Enter')
    expect(clicks).not.toHaveBeenCalled()
  })

  it('Space held on a button opens the menu', () => {
    const { menus, clicks, key } = setup('button')
    key('onKeyDown', ' ')
    vi.advanceTimersByTime(LONG_PRESS)
    key('onKeyUp', ' ')
    expect(menus).toHaveLength(1)
    expect(clicks).not.toHaveBeenCalled()
  })

  it('a short press clicks on release (Space toggles play on a row)', () => {
    const { menus, clicks, key } = setup('button')
    key('onKeyDown', ' ')
    vi.advanceTimersByTime(100)
    key('onKeyUp', ' ')
    expect(clicks).toHaveBeenCalledTimes(1)
    expect(menus).toHaveLength(0)
  })

  it('ignores auto-repeat: one menu, no clicks', () => {
    const { menus, clicks, key } = setup('button')
    key('onKeyDown', 'Enter')
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(60)
      key('onKeyDown', 'Enter', { repeat: true })
    }
    key('onKeyUp', 'Enter')
    expect(menus).toHaveLength(1)
    expect(clicks).not.toHaveBeenCalled()
  })

  it('Space on a link is left to the page (it scrolls)', () => {
    const { menus, key } = setup('a')
    expect(key('onKeyDown', ' ').preventDefault).not.toHaveBeenCalled()
    vi.advanceTimersByTime(LONG_PRESS)
    expect(menus).toHaveLength(0)
  })

  it('Shift+F10 and the ContextMenu key open it at once', () => {
    const { menus, key } = setup('a')
    key('onKeyDown', 'F10', { shiftKey: true })
    key('onKeyDown', 'ContextMenu')
    expect(menus).toHaveLength(2)
  })

  it('does nothing while typing', () => {
    const { menus, key, element } = setup('button')
    const input = document.createElement('input')
    element.append(input)
    const handlers = longPressHandlers()
    handlers.onKeyDown({ key: 'Enter', repeat: false, target: input, currentTarget: element, preventDefault: vi.fn() } as never)
    vi.advanceTimersByTime(LONG_PRESS)
    expect(menus).toHaveLength(0)
    void key
  })
})
