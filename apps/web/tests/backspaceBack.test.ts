import { beforeEach, describe, expect, it } from 'vitest'
import { backspaceGoesBack } from '../src/lib/tv'

/** A Backspace (or other key) pressed on `target`. */
function press(target: Element, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

describe('Backspace goes back', () => {
  beforeEach(() => {
    document.body.innerHTML = '<button id="tile">Tile</button><input id="field"><textarea id="notes"></textarea><div id="edit" contenteditable="true"></div>'
  })
  const el = (id: string) => document.getElementById(id)!

  it('on a page, outside fields', () => {
    expect(backspaceGoesBack(press(el('tile')), true)).toBe(true)
    expect(backspaceGoesBack(press(document.body), true)).toBe(true)
  })

  it('not while typing', () => {
    expect(backspaceGoesBack(press(el('field')), true)).toBe(false)
    expect(backspaceGoesBack(press(el('notes')), true)).toBe(false)
    Object.defineProperty(el('edit'), 'isContentEditable', { value: true })
    expect(backspaceGoesBack(press(el('edit')), true)).toBe(false)
  })

  it('not with a modifier, another key, a handled key, or over a dialog', () => {
    expect(backspaceGoesBack(press(el('tile'), { metaKey: true }), true)).toBe(false)
    expect(backspaceGoesBack(press(el('tile'), { key: 'Delete' }), true)).toBe(false)
    const handled = press(el('tile'))
    handled.preventDefault()
    expect(backspaceGoesBack(handled, true)).toBe(false)
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')
    expect(backspaceGoesBack(press(el('tile')), true)).toBe(false)
  })

  it('not on Home (no page above)', () => {
    expect(backspaceGoesBack(press(el('tile')), false)).toBe(false)
  })
})
