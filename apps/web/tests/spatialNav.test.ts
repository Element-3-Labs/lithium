import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, installSpatialNav, moveFocus } from '../src/lib/spatialNav'

// A tile row on the page, a row further down (under the bar), and the docked player bar.
function page(withLowerRow: boolean) {
  document.body.innerHTML = `
    <main>
      <button id="top" data-box="0,0">Top</button>
      ${withLowerRow ? '<button id="lower" data-box="0,900">Lower</button>' : ''}
    </main>
    <div role="region" aria-label="Now playing: A song">
      <a href="#" id="cover" data-box="0,1000">Cover</a>
      <button id="play" aria-label="Play A song" data-box="100,1000">Play</button>
    </div>`
  document.getElementById('top')!.focus()
}

describe('spatial navigation and the player bar', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [left, top] = (this.dataset.box ?? '0,0').split(',').map(Number)
      return { left, top, width: 80, height: 80, right: left! + 80, bottom: top! + 80, x: left, y: top, toJSON() {} } as DOMRect
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body })
    HTMLElement.prototype.scrollIntoView = () => {}
  })
  afterEach(() => vi.restoreAllMocks())

  it('Down goes to the row under the bar first, and to the bar only at the bottom', () => {
    page(true)
    moveFocus('down')
    expect(document.activeElement?.id).toBe('lower')
    page(false)
    moveFocus('down')
    expect(document.activeElement?.id).toBe('cover')
  })

  it('holding Down jumps to the bar’s Play button', () => {
    installSpatialNav()
    page(true)
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('lower')
    now += 100
    press(true) // a repeat before the hold: swallowed
    expect(document.activeElement?.id).toBe('lower')
    now += HOLD_MS
    press(true)
    expect(document.activeElement?.id).toBe('play')
    now += 100
    press(true) // still held: stays on the bar
    expect(document.activeElement?.id).toBe('play')
  })

  it('only Up leaves the bar', () => {
    page(false)
    document.body.insertAdjacentHTML('beforeend', '<button id="behind" data-box="0,1100">Behind</button><button id="beside" data-box="300,1000">Beside</button>')
    document.getElementById('play')!.focus()
    expect(moveFocus('down')).toBe(false)
    expect(moveFocus('right')).toBe(false) // the page's button beside the bar isn't reached
    expect(document.activeElement?.id).toBe('play')
    moveFocus('left')
    expect(document.activeElement?.id).toBe('cover')
    moveFocus('up')
    expect(document.activeElement?.id).toBe('top')
  })
})
