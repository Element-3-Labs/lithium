import { useSyncExternalStore } from 'react'
import { isTv } from './tv'

/** The phone layout's width (Tailwind's `md`, 48rem): narrower windows get the tab bar. */
const QUERY = '(max-width: 47.99rem)'

/** A phone-sized window, never in TV mode: the tab bar, the phone settings, the quick admin pages. */
export const isPhone = () => !isTv() && matchMedia(QUERY).matches

const subscribe = (change: () => void) => {
  const list = matchMedia(QUERY)
  list.addEventListener('change', change)
  return () => list.removeEventListener('change', change)
}

/** `isPhone()`, following the window as it's resized. */
export const usePhone = () => useSyncExternalStore(subscribe, isPhone, () => false)
