import { registerPlugin } from '@capacitor/core'
import { shell } from './connection'
import { createStore } from './store'

/** Where a tap can be felt: the iPhone and iPad app, and the Android app on a phone or tablet (not a TV). */
export function hasHaptics() {
  const current = shell()
  return current?.platform === 'ios' || (current?.platform === 'android' && !current.tv)
}

/** The iPhone app's light tap (apps/ios SceneDelegate.swift `HapticPlugin`): iOS web views can't vibrate. */
const ios = shell()?.platform === 'ios' ? registerPlugin<{ tap(): Promise<void> }>('Haptic') : null

/** Haptic feedback, on unless turned off on this device (Appearance). */
const KEY = 'lithium-haptics'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}
export const hapticFeedback = createStore(read())
export function setHapticFeedback(on: boolean) {
  hapticFeedback.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
  if (on) tap()
}

/** A light tap felt in the hand, in the phone and tablet apps, unless haptic feedback is off. */
export function tap() {
  if (!hapticFeedback.get() || !hasHaptics()) return
  if (ios) void ios.tap().catch(() => {})
  else navigator.vibrate?.(10)
}

/** What a press is felt on: every control, by its element or ARIA role, and media tiles. */
const CONTROLS = [
  'button', 'a[href]', 'summary', 'select', 'input[type=checkbox]', 'input[type=radio]', 'label[for]',
  '[role=button]', '[role=switch]', '[role=checkbox]', '[role=radio]', '[role=tab]', '[role=menuitem]',
  '[role=menuitemcheckbox]', '[role=menuitemradio]', '[role=option]', '[data-media]',
].join(',')

/** A label and the input it forwards its click to are one press: at most one tap in this time. */
const ONE_PRESS_MS = 50

/** Pressing a control is felt: a light tap. Returns the function that stops. */
export function installControlTaps() {
  let last = -Infinity
  const press = (event: MouseEvent) => {
    const control = (event.target as Element | null)?.closest?.(CONTROLS)
    if (!control || control.matches(':disabled, [aria-disabled=true]')) return
    const now = performance.now()
    if (now - last < ONE_PRESS_MS) return
    last = now
    tap()
  }
  addEventListener('click', press, { capture: true })
  return () => removeEventListener('click', press, { capture: true })
}
