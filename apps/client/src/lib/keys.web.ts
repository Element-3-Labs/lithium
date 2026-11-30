type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

function focusables(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[tabindex="0"], input, button')].filter((el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true'
  })
}

/** The closest focusable in `direction` from `from`, favouring the same row or column. */
export function nearest(from: DOMRect, candidates: { rect: DOMRect; el: HTMLElement }[], direction: Direction): HTMLElement | null {
  const cx = (r: DOMRect) => r.left + r.width / 2
  const cy = (r: DOMRect) => r.top + r.height / 2
  let best: { el: HTMLElement; score: number } | null = null
  for (const { rect, el } of candidates) {
    const dx = cx(rect) - cx(from)
    const dy = cy(rect) - cy(from)
    const ahead = { ArrowUp: -dy, ArrowDown: dy, ArrowLeft: -dx, ArrowRight: dx }[direction]
    if (ahead <= 1) continue
    const side = direction === 'ArrowUp' || direction === 'ArrowDown' ? Math.abs(dx) : Math.abs(dy)
    const score = ahead + side * 2
    if (!best || score < best.score) best = { el, score }
  }
  return best?.el ?? null
}

/**
 * Arrow keys move focus to the nearest item in that direction (like a TV remote), Escape goes back.
 * Text fields keep left/right for the caret.
 */
export function installKeys(back: () => void): () => void {
  const onKey = (event: KeyboardEvent) => {
    const active = document.activeElement as HTMLElement | null
    if (event.key === 'Escape' || (event.key === 'Backspace' && !(active instanceof HTMLInputElement))) {
      event.preventDefault()
      back()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    if (active instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return
    const all = focusables()
    if (!active || !all.includes(active)) {
      all[0]?.focus()
      event.preventDefault()
      return
    }
    const from = active.getBoundingClientRect()
    const target = nearest(from, all.filter((el) => el !== active).map((el) => ({ el, rect: el.getBoundingClientRect() })), event.key as Direction)
    if (target) {
      event.preventDefault()
      target.focus()
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  window.addEventListener('keydown', onKey)
  return () => window.removeEventListener('keydown', onKey)
}
