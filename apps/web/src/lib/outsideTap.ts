/**
 * A touch outside an open menu closes it as the finger goes down; the click the tap then makes
 * would land on whatever is under it (a song, which plays). That one click is swallowed. A mouse
 * click outside isn't: the page under it stays inert while a menu is open.
 */
export function swallowNextClick(event: CustomEvent<{ originalEvent: PointerEvent }>) {
  if (event.detail.originalEvent.pointerType === 'mouse') return
  const stop = (click: Event) => {
    click.preventDefault()
    click.stopPropagation()
    done()
  }
  const done = () => {
    document.removeEventListener('click', stop, true)
    clearTimeout(timer)
  }
  document.addEventListener('click', stop, true)
  // A tap that made no click (a scroll, a long press) leaves the next one alone.
  const timer = setTimeout(done, 600)
}
