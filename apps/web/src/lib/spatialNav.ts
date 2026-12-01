export type Direction = 'up' | 'down' | 'left' | 'right'
export type Box = { left: number; top: number; width: number; height: number }

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Index of the best candidate to move to from `from` in `direction`, or -1.
 * Candidates must lie in that direction; distance along the axis counts, sideways offset counts triple.
 */
export function pickNeighbor(from: Box, candidates: Box[], direction: Direction): number {
  const center = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 })
  const origin = center(from)
  let best = -1
  let bestScore = Infinity
  candidates.forEach((box, index) => {
    const c = center(box)
    const dx = c.x - origin.x
    const dy = c.y - origin.y
    const [along, across] =
      direction === 'left' ? [-dx, dy] : direction === 'right' ? [dx, dy] : direction === 'up' ? [-dy, dx] : [dy, dx]
    if (along <= 1) return
    const score = along + Math.abs(across) * 3
    if (score < bestScore) {
      bestScore = score
      best = index
    }
  })
  return best
}

const KEYS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

function isTextEntry(element: Element | null): boolean {
  return element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(element.type)) || (element instanceof HTMLElement && element.isContentEditable)
}

/** Arrow keys move focus to the nearest focusable element in that direction (D-pad / TV remote). */
export function installSpatialNav(root: Document = document) {
  // Keyboard mode: every focus shows its ring until the next mouse or touch press.
  const html = root.documentElement
  root.addEventListener('pointerdown', () => html.removeAttribute('data-keys'), true)
  root.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' || KEYS[event.key]) html.setAttribute('data-keys', '')
    },
    true,
  )
  root.addEventListener('keydown', (event) => {
    const direction = KEYS[event.key]
    if (!direction || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const active = root.activeElement
    // Leave arrows to text fields (left/right), sliders, media and open menus/listboxes.
    const horizontal = direction === 'left' || direction === 'right'
    if ((isTextEntry(active) || (active instanceof HTMLInputElement && active.type === 'range')) && horizontal) return
    if (active?.closest('[role="menu"], [role="listbox"], [role="slider"], [role="tablist"], video, audio')) return
    if (moveFocus(direction, root)) event.preventDefault()
  })
}

/** Moves focus to the nearest focusable element in `direction`; false when there is none. */
export function moveFocus(direction: Direction, root: Document = document): boolean {
  const active = root.activeElement
  const scope = active?.closest('[role="dialog"]') ?? root.body
  const candidates = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el !== active && el.offsetParent !== null && !el.closest('[inert]'),
  )
  if (!(active instanceof HTMLElement) || active === root.body) {
    candidates[0]?.focus()
    return !!candidates[0]
  }
  const index = pickNeighbor(active.getBoundingClientRect(), candidates.map((el) => el.getBoundingClientRect()), direction)
  if (index < 0) return false
  candidates[index]!.focus()
  candidates[index]!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  return true
}
