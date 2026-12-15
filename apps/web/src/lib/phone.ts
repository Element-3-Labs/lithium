import { useEffect, useState, useSyncExternalStore } from 'react'
import { appleMobile } from './capabilities'
import { isTv } from './tv'

/**
 * A phone or tablet (touch, no mouse; never a TV): its own buttons set the volume, so the app plays
 * at full volume and shows no volume control of its own.
 */
export const volumeOnDevice = () => !isTv() && (appleMobile || matchMedia('(hover: none) and (pointer: coarse)').matches)

/** The phone layout's width (Tailwind's `md`, 48rem): narrower windows get the tab bar. */
const QUERY = '(max-width: 47.99rem)'

/** A phone-sized window, never in TV mode: the tab bar, the phone settings, the quick admin pages. */
export const isPhone = () => !isTv() && matchMedia(QUERY).matches

const subscribe = (change: () => void) => {
  const list = matchMedia(QUERY)
  list.addEventListener('change', change)
  return () => list.removeEventListener('change', change)
}

let holds = 0
const holdListeners = new Set<() => void>()
const subscribeHolds = (change: () => void) => {
  holdListeners.add(change)
  return () => void holdListeners.delete(change)
}
const held = () => holds > 0

/**
 * Keeps the layout as it is until the returned function is called: a video playing in a page must
 * not lose that page when a phone turns on its side (wider than the line).
 */
export const holdLayout = () => {
  holds++
  holdListeners.forEach((l) => l())
  let released = false
  return () => {
    if (released) return
    released = true
    holds--
    holdListeners.forEach((l) => l())
  }
}

/**
 * `isPhone()`, following the window as it's resized. Layouts swap their whole tree on it (losing the
 * page's state), so only a width that stays across the line switches it, not a passing one (Chrome on
 * Linux crosses it during a full-page screenshot), and none while the layout is held ([`holdLayout`]).
 */
export const usePhone = () => {
  const now = useSyncExternalStore(subscribe, isPhone, () => false)
  const holding = useSyncExternalStore(subscribeHolds, held, () => false)
  const [settled, setSettled] = useState(now)
  useEffect(() => {
    if (holding) return
    const settle = setTimeout(() => setSettled(now), 250)
    return () => clearTimeout(settle)
  }, [now, holding])
  return settled
}
