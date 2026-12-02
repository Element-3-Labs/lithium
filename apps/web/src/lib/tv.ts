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

/** TVs, consoles and streaming sticks, from their browser's user agent: TV mode or not (a TV's own browser). */
const TV_BROWSER = /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AppleTV|\bAFT[A-Z]|CrKey|Android TV|GoogleTV|Xbox|PlayStation|Nintendo|Roku/i
export const tvBrowser = (userAgent: string) => TV_BROWSER.test(userAgent)

/** TV mode, or a TV's or console's own browser: no Download, no Jump to (no keyboard to type with). */
export const onTv = () => isTv() || tvBrowser(navigator.userAgent)
