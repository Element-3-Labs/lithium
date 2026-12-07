import { afterEach, describe, expect, it } from 'vitest'
import { findSpot, noteFocus, restoreFocus, spotOf } from '../src/lib/focusMemory'

const draw = (main: HTMLElement) => {
  main.innerHTML = `
    <button>Settings</button>
    <a href="/title/1">Dune</a><a href="/title/2">Heat</a>
    <a href="/title/1">Dune, again in another row</a>
    <button>Show all</button>`
}

describe('focus memory', () => {
  afterEach(() => void (document.body.innerHTML = ''))

  it('finds a link by its address and which one it was, a button by its place', () => {
    const main = document.createElement('main')
    draw(main)
    const second = main.querySelectorAll('a')[2]!
    const spot = spotOf(main, second)
    expect(spot).toEqual({ href: '/title/1', nth: 1 })
    const button = main.querySelectorAll('button')[1]!
    const place = spotOf(main, button)
    draw(main) // the page drawn anew
    expect(findSpot(main, spot)?.textContent).toBe('Dune, again in another row')
    expect(findSpot(main, place)?.textContent).toBe('Show all')
  })

  it('Back puts focus where it was once the page has drawn it', async () => {
    const main = document.body.appendChild(document.createElement('main'))
    HTMLElement.prototype.scrollIntoView = () => {}
    draw(main)
    const unnote = noteFocus(main, 'entry')
    main.querySelectorAll('a')[1]!.focus()
    unnote()
    main.innerHTML = '' // left, then back: the page loads its content again
    const cancel = restoreFocus(main, 'entry')
    draw(main)
    await new Promise((resolve) => setTimeout(resolve))
    expect(document.activeElement?.textContent).toBe('Heat')
    cancel()
  })
})
