import { shell } from './connection'
import { installSpatialNav } from './spatialNav'

/**
 * TV support: `?tv=1` (remembered for the session) or a TV app shell turns on the 10-foot scale; arrows move focus everywhere.
 * `back` goes to the page visited before (lib/back); `canGoBack`: there is one (not on Home).
 */
export function installTv(back: () => void, canGoBack: () => boolean) {
  const params = new URLSearchParams(location.search)
  try {
    if (params.has('tv')) sessionStorage.setItem('lithium-tv', params.get('tv') === '0' ? '0' : '1')
    if (sessionStorage.getItem('lithium-tv') === '1' || shell()?.tv) document.documentElement.classList.add('tv')
  } catch {
    if (shell()?.tv) document.documentElement.classList.add('tv')
  }
  installSpatialNav()
  // Escape goes back on TV remotes, unless a dialog handles it; so does Backspace outside fields.
  addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) back()
    else if (backspaceGoesBack(event, canGoBack())) {
      event.preventDefault()
      back()
    }
  })
}

/**
 * Whether Backspace goes back: alone, not while typing (a field, a list to pick from, editable
 * text), not over a dialog, and only when there is a page above (`canGoBack`).
 */
export function backspaceGoesBack(event: KeyboardEvent, canGoBack: boolean): boolean {
  const target = event.target as HTMLElement | null
  const typing = !!target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')
  const alone = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
  return event.key === 'Backspace' && alone && !event.defaultPrevented && !typing && !document.querySelector('[role="dialog"]') && canGoBack
}

export const isTv = () => document.documentElement.classList.contains('tv')

/** TVs, consoles and streaming sticks, from their browser's user agent: TV mode or not (a TV's own browser). */
const TV_BROWSER = /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AppleTV|\bAFT[A-Z]|CrKey|Android TV|GoogleTV|Xbox|PlayStation|Nintendo|Roku/i
export const tvBrowser = (userAgent: string) => TV_BROWSER.test(userAgent)

/** TV mode, or a TV's or console's own browser: no Download, no Jump to (no keyboard to type with). */
export const onTv = () => isTv() || tvBrowser(navigator.userAgent)
