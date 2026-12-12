import { registerPlugin } from '@capacitor/core'
import { shell } from './connection'

/** The iPhone app's light tap (apps/ios SceneDelegate.swift `HapticPlugin`): iOS web views can't vibrate. */
const ios = shell()?.platform === 'ios' ? registerPlugin<{ tap(): Promise<void> }>('Haptic') : null

/** A light tap felt in the hand, in the phone and tablet apps. */
export function tap() {
  if (ios) void ios.tap().catch(() => {})
  else if (shell()?.platform === 'android' && !shell()?.tv) navigator.vibrate?.(10)
}

/** Pressing a media tile (`data-media`) is felt: a light tap. Returns the function that stops. */
export function installTileTaps() {
  const press = (event: MouseEvent) => void ((event.target as Element | null)?.closest?.('[data-media]') && tap())
  addEventListener('click', press, { capture: true })
  return () => removeEventListener('click', press, { capture: true })
}
