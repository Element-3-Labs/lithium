/** Form fields, which Space types into or sets: Space stays theirs. Buttons and links don't keep it. */
const SPACE_OWNERS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="checkbox"], [role="switch"], [role="radio"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="slider"], [role="combobox"]'

/**
 * Whether Space is the page's (it then never scrolls; it plays or pauses what plays): not while
 * typing, on a form field, or with a dialog open (the full-screen player, `data-player`,
 * handles its own keys and still counts as the page).
 */
export function pageSpaceToggles(event: KeyboardEvent): boolean {
  if (event.key !== ' ' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return false
  if (event.target instanceof Element && event.target.closest(SPACE_OWNERS)) return false
  return !document.querySelector('[role="dialog"]:not([data-player]), [role="alertdialog"]')
}

export type PlayerAction =
  | 'toggle'
  | 'back10'
  | 'forward30'
  | 'volumeUp'
  | 'volumeDown'
  | 'fullscreen'
  | 'mute'
  | 'nextSubtitle'
  | 'info'
  | 'nextEpisode'
  | 'closePanel'
  | 'close'

export type PlayerKeyState = {
  controlsVisible: boolean
  tv: boolean
  panelOpen: boolean
  /** Focus is on the player or one of its controls (not on Skip or Up next, shown over the picture). */
  onControls?: boolean
}

/**
 * What a key does in the player, or `null` to leave it alone. On a TV with the controls showing,
 * arrows move focus between the controls (spatial navigation) instead of seeking or changing volume;
 * with them hidden, OK plays or pauses whatever hidden control kept the focus.
 */
export function playerAction(key: string, { controlsVisible, tv, panelOpen, onControls = true }: PlayerKeyState): PlayerAction | null {
  const arrowsNavigate = tv && controlsVisible
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case ' ':
    case 'k':
    case 'MediaPlayPause':
      return 'toggle'
    case 'ArrowLeft':
      return arrowsNavigate ? null : 'back10'
    case 'j':
      return 'back10'
    case 'ArrowRight':
      return arrowsNavigate ? null : 'forward30'
    case 'l':
      return 'forward30'
    case 'ArrowUp':
      return arrowsNavigate ? null : 'volumeUp'
    case 'ArrowDown':
      return arrowsNavigate ? null : 'volumeDown'
    case 'Enter':
      return tv && !controlsVisible && !panelOpen && onControls ? 'toggle' : null
    case 'f':
      return 'fullscreen'
    case 'm':
      return 'mute'
    case 's':
      return 'nextSubtitle'
    case 'i':
      return 'info'
    case 'n':
      return 'nextEpisode'
    case 'Escape':
      return panelOpen ? 'closePanel' : 'close'
    default:
      return null
  }
}
