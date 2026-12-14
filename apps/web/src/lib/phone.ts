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

/**
 * `isPhone()`, following the window as it's resized. Layouts swap their whole tree on it (losing the
 * page's state), so only a width that stays across the line switches it, not a passing one (Chrome on
 * Linux crosses it during a full-page screenshot).
 */
export const usePhone = () => {
  const now = useSyncExternalStore(subscribe, isPhone, () => false)
  const [settled, setSettled] = useState(now)
  useEffect(() => {
    const settle = setTimeout(() => setSettled(now), 250)
    return () => clearTimeout(settle)
  }, [now])
  return settled
}
