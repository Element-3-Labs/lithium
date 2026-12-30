import { arrivalTarget } from './focusFirstMedia'
import { tick } from './navSound'
export type Direction = 'up' | 'down' | 'left' | 'right'
export type Box = { left: number; top: number; width: number; height: number }

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Index of the best candidate to move to from `from` in `direction`, or -1.
 * Candidates must lie in that direction. Distance along the axis counts; the sideways gap between
 * the two boxes counts triple (none when they overlap, so a wide field reaches the row under it);
 * among equals, the one lined up with `from`'s start edge wins (the first of a row of choices).
 * Left and Right skip what lies further up or down than across.
 */
export function pickNeighbor(from: Box, candidates: Box[], direction: Direction, fromEdge = true): number {
  const center = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 })
  const origin = center(from)
  const vertical = direction === 'up' || direction === 'down'
  let best = -1
  let bestScore = Infinity
  candidates.forEach((box, index) => {
    const c = center(box)
    // Sideways, first from the near edge: under a wide control (two columns of a grid) isn't beside
    // it. Nothing past the edge (a full-width seek bar): from the centre.
    const [left, right] = fromEdge ? [from.left, from.left + from.width] : [origin.x, origin.x]
    const along = direction === 'left' ? left - c.x : direction === 'right' ? c.x - right : direction === 'up' ? origin.y - c.y : c.y - origin.y
    if (along <= 1) return
    const [start, size, fromStart, fromSize] = vertical ? [box.left, box.width, from.left, from.width] : [box.top, box.height, from.top, from.height]
    const gap = Math.max(0, start - (fromStart + fromSize), fromStart - (start + size))
    // Sideways, only what is roughly level: Right at a row's end doesn't jump to a control far above.
    if (!vertical && gap > along) return
    const score = along + gap * 3 + Math.abs(start - fromStart) * 0.1
    if (score < bestScore) {
      bestScore = score
      best = index
    }
  })
  return best < 0 && fromEdge && !vertical ? pickNeighbor(from, candidates, direction, false) : best
}

/** Index of the first box (in page order) on screen in a `width` × `height` viewport, or -1. */
export function firstVisible(boxes: Box[], width: number, height: number): number {
  return boxes.findIndex((b) => b.width > 0 && b.height > 0 && b.top < height && b.top + b.height > 0 && b.left < width && b.left + b.width > 0)
}

const KEYS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

/** What a key does on a focused slider. */
export type RangeKeyAction = 'start' | 'stop' | 'stop-and-move' | 'adjust' | 'move' | null

/**
 * A slider is passed through until OK starts adjusting it: then Left/Right change it, and OK, Back,
 * Up or Down stop (Up and Down also move focus on). A vertical slider (an equalizer band) turns
 * this around: Up/Down change it, Left/Right stop and move on. `null`: not the slider's business.
 */
export function rangeKey(key: string, adjusting: boolean, vertical = false): RangeKeyAction {
  if (key === 'Enter') return adjusting ? 'stop' : 'start'
  if (!adjusting) return KEYS[key] ? 'move' : null
  if (key === 'Escape') return 'stop'
  const across = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  const along = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
  if (across.includes(key)) return 'stop-and-move'
  return along.includes(key) ? 'adjust' : null
}

const isRange = (element: unknown): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === 'range'

function isTextEntry(element: Element | null): boolean {
  return element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(element.type)) || (element instanceof HTMLElement && element.isContentEditable)
}

/** Ends adjusting `slider`; `adjustend` tells it whether to keep (`detail: true`) or drop what it was set to. */
function stopAdjusting(slider: HTMLInputElement, keep: boolean) {
  if (!slider.hasAttribute('data-adjusting')) return
  slider.removeAttribute('data-adjusting')
  slider.dispatchEvent(new CustomEvent('adjustend', { detail: keep }))
}

/** Arrow keys move focus to the nearest focusable element in that direction (D-pad / TV remote). */
export function installSpatialNav(root: Document = document) {
  // Keyboard mode: every focus shows its ring until the next mouse or touch press.
  const html = root.documentElement
  /** Whether keyboard mode was already on before this key: else the person starts using keys now. */
  let wasKeys = false
  /** An arrow was held until it acted (the bar, the full player, the queue, the sidebar): its repeats go nowhere. */
  let jumped = false
  root.addEventListener('pointerdown', () => html.removeAttribute('data-keys'), true)
  root.addEventListener(
    'keydown',
    (event) => {
      if (!event.repeat) jumped = false
      else if (jumped && KEYS[event.key]) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      wasKeys = html.hasAttribute('data-keys')
      if (event.key === 'Tab' || KEYS[event.key]) html.setAttribute('data-keys', '')
    },
    true,
  )
  // Sliders: pressed or clicked, they're being adjusted; left, they're not.
  // A pointer adjusts only while it's pressed: WebKit doesn't focus a clicked slider, so it would
  // never lose focus and the handle would keep its adjusting look.
  let pressed: HTMLInputElement | null = null
  root.addEventListener('pointerdown', (event) => isRange(event.target) && (pressed = event.target).setAttribute('data-adjusting', ''), true)
  const release = () => {
    if (pressed) stopAdjusting(pressed, true)
    pressed = null
  }
  root.addEventListener('pointerup', release, true)
  root.addEventListener('pointercancel', release, true)
  root.addEventListener('focusout', (event) => isRange(event.target) && stopAdjusting(event.target, true), true)
  // Before every other handler, so Back/Escape while adjusting neither closes a player nor goes back.
  root.addEventListener(
    'keydown',
    (event) => {
      const active = root.activeElement
      if (!isRange(active) || event.altKey || event.ctrlKey || event.metaKey) return
      const action = rangeKey(event.key, active.hasAttribute('data-adjusting'), getComputedStyle(active).writingMode.startsWith('vertical'))
      // Adjusting: the slider's own arrows.
      if (!action || action === 'adjust') return
      event.preventDefault()
      event.stopPropagation()
      if (action === 'start') active.setAttribute('data-adjusting', '')
      // Back cancels what was being set; OK, Up and Down keep it.
      else stopAdjusting(active, event.key !== 'Escape')
      if (action === 'move' || action === 'stop-and-move') moveFocus(KEYS[event.key]!, root)
    },
    true,
  )
  // OK chooses: on its own, Enter on a radio button or a checkbox sends the form, and a remote has no Space.
  root.addEventListener('keydown', (event) => {
    const active = root.activeElement
    if (event.key !== 'Enter' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    if (!(active instanceof HTMLInputElement) || !['checkbox', 'radio'].includes(active.type)) return
    event.preventDefault()
    if (!event.repeat) active.click()
  })
  /** When the arrow being held was first pressed. */
  let heldAt = 0
  root.addEventListener('keydown', (event) => {
    const direction = KEYS[event.key]
    if (!direction || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const active = root.activeElement
    // Leave arrows to text fields (left/right), sliders (handled above), media and open menus/listboxes.
    const horizontal = direction === 'left' || direction === 'right'
    if ((isTextEntry(active) && horizontal) || isRange(active)) return
    if (active?.closest('[role="menu"], [role="listbox"], [role="slider"], [role="tablist"], video, audio')) return
    // Holding Down jumps to the player bar, holding Up opens the full player (a song's bar has its
    // expand button), holding Right opens the queue (the bar's Queue button), holding Left goes to the
    // sidebar's first item (Home, or what the person put first); their key repeats don't move focus on meanwhile.
    const bar = root.querySelector(PLAYER_BAR)
    const expand = bar?.querySelector<HTMLElement>('[data-expand]')
    const queueButton = bar?.querySelector<HTMLElement>('[data-queue-button]')
    // The first of the person's arranged items (`data-nav-list`), else the sidebar's first link.
    const sideFirst = [...root.querySelectorAll<HTMLElement>(`[data-nav-side] [data-nav-list] :is(${FOCUSABLE})`), ...root.querySelectorAll<HTMLElement>(`[data-nav-side] :is(${FOCUSABLE})`)].find((el) => el.offsetParent !== null && !el.closest('[inert]'))
    // In the sidebar, holding Down jumps a section instead, never to the bar (see `sidebarJump`).
    const side = active?.closest('[data-nav-side]')
    const sideDown = side && active ? sidebarJump(side, active) : null
    const holding = { down: side ? sideDown : bar && !bar.contains(active), up: expand, right: queueButton, left: sideFirst && sideFirst !== active }[direction]
    if (holding && !active?.closest('[role="dialog"]')) {
      if (!event.repeat) heldAt = performance.now()
      else {
        event.preventDefault()
        if (performance.now() - heldAt >= HOLD_MS && !jumped) {
          if (direction === 'down' && sideDown) {
            sideDown.focus({ preventScroll: true })
            revealIn(sideDown, side!)
            tick()
            jumped = true
          } else if (direction === 'down') jumped = focusBar(bar!)
          else if (direction === 'left') {
            sideFirst!.focus({ preventScroll: true })
            tick()
            jumped = true
          } else {
            ;(direction === 'up' ? expand : queueButton)!.click()
            jumped = true
          }
        }
        return
      }
    }
    // Starting with keys (nothing focused, or after the mouse, outside the page's media): the first
    // media on screen, not the sidebar.
    const main = root.querySelector('main')
    const starting = !active || active === root.body || (!wasKeys && !active.closest('[data-nav-pages]') && !active.closest('[role="dialog"]') && !(main?.contains(active) && active.closest('[data-media]')))
    if (starting && !isTextEntry(active) && main && focusFirstVisibleMedia(main)) return event.preventDefault()
    if (moveFocus(direction, root)) event.preventDefault()
  })
}

/** On a closed dropdown or menu button, Up and Down move focus on instead of opening it (OK opens it). */
export function arrowsMoveOn(event: { key: string; preventDefault(): void }) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  moveFocus(event.key === 'ArrowDown' ? 'down' : 'up')
}

/** Focuses the first media tile on screen in `main`, else where the page starts (a settings form's first field); false when there is neither. */
function focusFirstVisibleMedia(main: Element): boolean {
  const media = [...main.querySelectorAll<HTMLElement>('[data-media]')].filter((el) => !el.closest('[inert]'))
  const index = firstVisible(
    media.map((el) => el.getBoundingClientRect()),
    innerWidth,
    innerHeight,
  )
  const first = media[index] ?? arrivalTarget(main)
  if (!first) return false
  first.focus({ preventScroll: true })
  first.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  tick()
  return true
}

/**
 * Where holding Down in the sidebar goes: from above the playlists, their first one (Favorites; their
 * heading when they're closed); from them or below, the profile menu; from the profile menu, nowhere.
 */
export function sidebarJump(side: Element, active: Element): HTMLElement | null {
  const playlists = side.querySelector('[data-nav-playlists]')
  const profile = side.querySelector<HTMLElement>('[data-nav-profile]')
  if (profile?.contains(active)) return null
  if (playlists && !playlists.contains(active) && active.compareDocumentPosition(playlists) & Node.DOCUMENT_POSITION_FOLLOWING) {
    const inside = [...playlists.querySelectorAll<HTMLElement>(`:is(${FOCUSABLE})`)]
    // A playlist's link (not "New playlist", the one with a label of its own).
    return inside.find((el) => el.matches('a[href]:not([aria-label])')) ?? inside[0] ?? profile
  }
  return profile
}

/** The music or preview bar docked at the bottom. */
const PLAYER_BAR = '[role="region"][aria-label^="Now playing"]'
/** How long Down or Up is held before it acts. */
export const HOLD_MS = 500

/** Focuses the bar's Play/Pause button (else its first control); false when it has none. */
function focusBar(bar: Element): boolean {
  const target = bar.querySelector<HTMLElement>('button[aria-label^="Play"]:not([disabled]), button[aria-label^="Pause"]:not([disabled])') ?? bar.querySelector<HTMLElement>(FOCUSABLE)
  if (!target) return false
  target.focus({ preventScroll: true })
  tick()
  return true
}

/** Where `el` is on screen. In a block turned as a whole (`data-nav-turned`), as if it weren't: its rows stay rows. */
function placeOf(el: HTMLElement): Box {
  const turned = el.closest<HTMLElement>('[data-nav-turned]')
  if (!turned) return el.getBoundingClientRect()
  const laid = (of: HTMLElement) => {
    let [left, top] = [0, 0]
    for (let at: HTMLElement | null = of; at; at = at.offsetParent as HTMLElement | null) {
      left += at.offsetLeft
      top += at.offsetTop
    }
    return { left, top }
  }
  // It turns about its middle, which stays where it is.
  const around = turned.getBoundingClientRect()
  const [own, block] = [laid(el), laid(turned)]
  return {
    left: around.left + (around.width - turned.offsetWidth) / 2 + own.left - block.left,
    top: around.top + (around.height - turned.offsetHeight) / 2 + own.top - block.top,
    width: el.offsetWidth,
    height: el.offsetHeight,
  }
}

/** Moves focus to the nearest focusable element in `direction`; false when there is none. */
export function moveFocus(direction: Direction, root: Document = document): boolean {
  const active = root.activeElement
  const scope = active?.closest('[role="dialog"]') ?? root.body
  // The sidebar (`data-nav-side`) is entered and left sideways only: Up or Down at the top or bottom of a page,
  // or of the sidebar (its profile menu, above the music bar), stays put.
  const vertical = direction === 'up' || direction === 'down'
  const inSide = !!active?.closest('[data-nav-side]')
  let candidates = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    // tabindex -1 is reachable by pointer only (a tile's "⋯": its menu opens with a long press).
    (el) => el !== active && el.tabIndex >= 0 && el.offsetParent !== null && !el.closest('[inert]') && (!vertical || !!el.closest('[data-nav-side]') === inSide),
  )
  if (!(active instanceof HTMLElement) || active === root.body) {
    // Nothing focused: start in the page, never on Back.
    const pageFirst = candidates.filter((el) => !el.closest('[data-back]'))
    const first = pageFirst.find((el) => el.closest('main')) ?? pageFirst[0]
    first?.focus()
    return !!first
  }
  const from = placeOf(active)
  // A list of pages beside the one shown (`data-nav-pages`, settings): Up and Down walk it, Right
  // enters the page where it starts. From outside it's one target, level with everything: Left (or
  // Right from the sidebar) goes to the current page's row (its group's heading when closed), Up and Down never enter it.
  const pages = [...scope.querySelectorAll<HTMLElement>('[data-nav-pages]')].find((el) => el.offsetParent !== null && !el.closest('[inert]'))
  const horizontal = direction === 'left' || direction === 'right'
  const here = !pages?.contains(active) && horizontal ? (pages?.querySelector<HTMLElement>('[data-nav-here]') ?? null) : null
  const boxOf = (el: HTMLElement): Box => {
    const box = placeOf(el)
    return el === here ? { left: box.left, width: box.width, top: from.top, height: from.height } : box
  }
  if (pages?.contains(active)) {
    const own = candidates.filter((el) => pages.contains(el))
    const outside = candidates.filter((el) => !pages.contains(el))
    if (direction === 'right') {
      const page = pages.nextElementSibling
      const start = page && (arrivalTarget(page) ?? outside.find((el) => page.contains(el)))
      if (start) return land(start)
    } else if (horizontal) candidates = outside
    else candidates = pickNeighbor(from, own.map(boxOf), direction) >= 0 ? own : outside.filter((el) => !el.closest('[data-nav-side]'))
  } else if (pages) candidates = candidates.filter((el) => el === here || !pages.contains(el))
  // In a side-scrolling row (`data-nav-row`), Left and Right go through all its tiles first (scrolled
  // away ones too), then only to what spans its height (the sidebar), never the buttons over it.
  const row = (direction === 'left' || direction === 'right') && active.closest('[data-nav-row]')
  if (row) {
    const tiles = candidates.filter((el) => row.contains(el))
    const band = row.getBoundingClientRect()
    candidates =
      pickNeighbor(from, tiles.map(boxOf), direction) >= 0
        ? tiles
        : candidates.filter((el) => {
            const box = boxOf(el)
            return box.top < band.top + band.height && box.top + box.height > band.top
          })
  }
  // From the page, the player bar comes last: the rows under it first (they scroll up), the bar once nothing is left.
  const inBar = (el: Element) => !!el.closest(PLAYER_BAR)
  // In the bar, only Up leaves it: the other arrows move between its controls.
  const page = !inBar(active) ? candidates.filter((el) => !inBar(el)) : direction === 'up' ? candidates : candidates.filter(inBar)
  let index = pickNeighbor(from, page.map(boxOf), direction)
  if (index >= 0) index = candidates.indexOf(page[index]!)
  else if (!inBar(active)) index = pickNeighbor(from, candidates.map(boxOf), direction)
  if (index < 0) return false
  let next = candidates[index]!
  // A group marked `data-nav-entry` (the sidebar's icon row) is entered at its first element, from any side.
  const group = next.closest('[data-nav-entry]')
  if (group && !group.contains(active)) next = candidates.find((el) => group.contains(el)) ?? next
  return land(next)
}

function land(next: HTMLElement): true {
  // Glide to it instead of jumping (the page and side-scrolling rows alike); reduced motion jumps.
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
  next.focus({ preventScroll: true })
  const side = next.closest('[data-nav-side], [data-nav-pages]')
  if (side) revealIn(next, side, side.hasAttribute('data-nav-pages') ? ROW_AIR : 0)
  else next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
  tick()
  return true
}

/** Air kept around a focused row of the settings list. */
export const ROW_AIR = 8

/** Scrolls only the boxes between `el` and `stop`: on the sticky sidebar, scrollIntoView scrolls the page too. `room`: kept free around it. */
export function revealIn(el: HTMLElement, stop: Element, room = 0) {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const item = el.getBoundingClientRect()
    const area = box.getBoundingClientRect()
    if (item.top - room < area.top) box.scrollTop -= area.top - item.top + room
    else if (item.bottom + room > area.bottom) box.scrollTop += item.bottom - area.bottom + room
    if (box === stop) break
  }
}
