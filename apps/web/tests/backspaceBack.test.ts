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
    history.replaceState({ idx: 1 }, '')
  })
  const el = (id: string) => document.getElementById(id)!

  it('on a page, outside fields', () => {
    expect(backspaceGoesBack(press(el('tile')))).toBe(true)
    expect(backspaceGoesBack(press(document.body))).toBe(true)
  })

  it('not while typing', () => {
    expect(backspaceGoesBack(press(el('field')))).toBe(false)
    expect(backspaceGoesBack(press(el('notes')))).toBe(false)
    Object.defineProperty(el('edit'), 'isContentEditable', { value: true })
    expect(backspaceGoesBack(press(el('edit')))).toBe(false)
  })

  it('not with a modifier, another key, a handled key, or over a dialog', () => {
    expect(backspaceGoesBack(press(el('tile'), { metaKey: true }))).toBe(false)
    expect(backspaceGoesBack(press(el('tile'), { key: 'Delete' }))).toBe(false)
    const handled = press(el('tile'))
    handled.preventDefault()
    expect(backspaceGoesBack(handled)).toBe(false)
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')
    expect(backspaceGoesBack(press(el('tile')))).toBe(false)
  })

  it('never out of the app', () => {
    history.replaceState({ idx: 0 }, '')
    expect(backspaceGoesBack(press(el('tile')))).toBe(false)
  })
})
