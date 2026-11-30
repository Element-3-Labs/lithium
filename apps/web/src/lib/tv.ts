import { shell } from './connection'
import { installSpatialNav } from './spatialNav'

/** TV support: `?tv=1` (remembered for the session) or a TV app shell turns on the 10-foot scale; arrows move focus everywhere. */
export function installTv(back: () => void) {
  const params = new URLSearchParams(location.search)
  try {
    if (params.has('tv')) sessionStorage.setItem('lithium-tv', params.get('tv') === '0' ? '0' : '1')
    if (sessionStorage.getItem('lithium-tv') === '1' || shell()?.tv) document.documentElement.classList.add('tv')
  } catch {
    if (shell()?.tv) document.documentElement.classList.add('tv')
  }
  installSpatialNav()
  // Escape goes back on TV remotes, unless a dialog handles it.
  addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) back()
  })
}

export const isTv = () => document.documentElement.classList.contains('tv')
