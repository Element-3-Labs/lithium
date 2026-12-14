import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Shell } from '@/lib/connection'

let current: Shell | null = { platform: 'android', tv: false, form: 'phone' }
vi.mock('@/lib/connection', () => ({ shell: () => current }))
const { hapticFeedback, hasHaptics, installControlTaps, setHapticFeedback } = await import('@/lib/haptics')

const vibrate = vi.fn()
let now = 0
let stop = () => {}

beforeEach(() => {
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  current = { platform: 'android', tv: false, form: 'phone' }
  hapticFeedback.set(true)
  vibrate.mockClear()
  stop = installControlTaps()
})
afterEach(() => {
  stop()
  document.body.innerHTML = ''
  localStorage.clear()
  vi.restoreAllMocks()
})

/** Presses an element, a moment after the last press. */
function press(selector: string) {
  now += 1000
  document.querySelector<HTMLElement>(selector)!.click()
}

test('every control taps once; text and disabled controls don’t', () => {
  document.body.innerHTML = `
    <button id="b">Play</button><a id="l" href="/artist/1">Muse</a>
    <button id="s" role="switch" aria-checked="false"></button><div role="menuitem" id="m">Edit</div>
    <a id="t" data-media><img id="p"></a><p id="x">A description</p>
    <button id="d" disabled>Save</button><div role="button" aria-disabled="true" id="ad">Off</div>`
  for (const control of ['#b', '#l', '#s', '#m', '#p']) {
    press(control)
    expect(vibrate, control).toHaveBeenCalledTimes(1)
    vibrate.mockClear()
  }
  for (const silent of ['#x', '#d', '#ad']) press(silent)
  expect(vibrate).not.toHaveBeenCalled()
})

test('a label and the checkbox it forwards to are one tap', () => {
  document.body.innerHTML = '<label for="c" id="lab">Remember</label><input type="checkbox" id="c">'
  press('#lab')
  expect(vibrate).toHaveBeenCalledTimes(1)
  expect(document.querySelector<HTMLInputElement>('#c')!.checked).toBe(true)
})

test('turned off: nothing taps, and it is kept; turned on: one tap at once', () => {
  document.body.innerHTML = '<button id="b">Play</button>'
  setHapticFeedback(false)
  press('#b')
  expect(vibrate).not.toHaveBeenCalled()
  expect(localStorage.getItem('lithium-haptics')).toBe('off')
  setHapticFeedback(true)
  expect(vibrate).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem('lithium-haptics')).toBe('on')
})

test('only the phone and tablet apps have haptics', () => {
  document.body.innerHTML = '<button id="b">Play</button>'
  expect(hasHaptics()).toBe(true)
  for (const shell of [{ platform: 'android', tv: true }, { platform: 'desktop', tv: false }, { platform: 'tizen', tv: true }, null] as const) {
    current = shell
    expect(hasHaptics()).toBe(false)
    press('#b')
  }
  expect(vibrate).not.toHaveBeenCalled()
  current = { platform: 'ios', tv: false, form: 'tablet' }
  expect(hasHaptics()).toBe(true)
})
