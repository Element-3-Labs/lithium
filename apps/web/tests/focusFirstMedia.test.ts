import { afterEach, describe, expect, it } from 'vitest'
import { focusFirstMedia, keyboardOrTv } from '../src/lib/focusFirstMedia'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function page(html = '') {
  const main = document.createElement('main')
  main.innerHTML = html
  document.body.append(main)
  return main
}

describe('focus on arrival', () => {
  afterEach(() => {
    document.body.replaceChildren()
    document.documentElement.className = ''
    document.documentElement.removeAttribute('data-keys')
  })

  it('applies to keyboard and TV users only', () => {
    expect(keyboardOrTv()).toBe(false)
    document.documentElement.setAttribute('data-keys', '')
    expect(keyboardOrTv()).toBe(true)
    document.documentElement.removeAttribute('data-keys')
    document.documentElement.classList.add('tv')
    expect(keyboardOrTv()).toBe(true)
  })

  it('starts on the first control of a marked list when it has no media', () => {
    const main = page('<nav><a href="/x">Tab</a></nav><ol data-arrival><li><button disabled>Off</button><button>First row</button></li></ol>')
    focusFirstMedia(main)
    expect((document.activeElement as HTMLElement).textContent).toBe('First row')
  })

  it("starts on a page's own mark, not on its layout's around it", () => {
    const main = page('<section data-arrival><button>Section</button><form data-arrival><input aria-label="Name"></form></section>')
    focusFirstMedia(main)
    expect(document.activeElement).toBe(main.querySelector('input'))
  })

  it('moves off Back, which keeps focus after it brought the person here', () => {
    const main = page('<button data-back>Back</button><div data-arrival><button>Play</button></div>')
    main.querySelector<HTMLElement>('[data-back]')!.focus()
    focusFirstMedia(main)
    expect((document.activeElement as HTMLElement).textContent).toBe('Play')
  })

  it('focuses the first media tile, also once it loads', async () => {
    const main = page('<h1>Home</h1><a href="/x">Not media</a><a href="/t/1" data-media>One</a><a href="/t/2" data-media>Two</a>')
    focusFirstMedia(main)
    expect((document.activeElement as HTMLElement).textContent).toBe('One')

    const later = page('<p>Loading…</p>')
    focusFirstMedia(later)
    later.insertAdjacentHTML('beforeend', '<a href="/t/3" data-media>Three</a>')
    await tick()
    expect((document.activeElement as HTMLElement).textContent).toBe('Three')
  })

  it('moves up when an earlier row loads after a later one', async () => {
    const main = page('<section id="recent"></section><section><a href="/t/9" data-media>Playlist</a></section>')
    focusFirstMedia(main)
    expect((document.activeElement as HTMLElement).textContent).toBe('Playlist')
    main.querySelector('#recent')!.innerHTML = '<a href="/t/1" data-media>Recent</a>'
    await tick()
    expect((document.activeElement as HTMLElement).textContent).toBe('Recent')
  })

  it('leaves focus the page took itself, and stops when cancelled', async () => {
    const main = page('<input aria-label="Search">')
    main.querySelector('input')!.focus()
    focusFirstMedia(main)
    main.insertAdjacentHTML('beforeend', '<a href="/t/1" data-media>One</a>')
    await tick()
    expect(document.activeElement?.tagName).toBe('INPUT')

    const other = page('')
    ;(document.activeElement as HTMLElement).blur()
    const cancel = focusFirstMedia(other)
    cancel()
    other.insertAdjacentHTML('beforeend', '<a href="/t/2" data-media>Two</a>')
    await tick()
    expect(document.activeElement).toBe(document.body)
  })

  it('waits for slow pages, and comes back when the page replaces its tiles', async () => {
    const main = page('<p>Loading…</p>')
    focusFirstMedia(main)
    main.innerHTML = '<a href="/t/1" data-media>Cached</a>'
    await tick()
    expect(document.activeElement?.textContent).toBe('Cached')
    // Fresh rows replace the cached ones: focus would fall off.
    main.innerHTML = '<a href="/t/2" data-media>Fresh</a>'
    await tick()
    expect(document.activeElement?.textContent).toBe('Fresh')
  })

  it('stops once the person presses a key', async () => {
    const main = page('<a href="/t/1" data-media>One</a>')
    focusFirstMedia(main)
    expect(document.activeElement?.textContent).toBe('One')
    // isTrusted is false for synthetic events: stand in for a real key press.
    const key = new KeyboardEvent('keydown', { key: 'ArrowRight' })
    Object.defineProperty(key, 'isTrusted', { value: true })
    dispatchEvent(key)
    ;(document.activeElement as HTMLElement).blur()
    main.innerHTML = '<a href="/t/2" data-media>Two</a>'
    await tick()
    expect(document.activeElement).toBe(document.body)
  })

  it('starts where the page says (the calendar: today)', () => {
    const main = page('<section><a href="/t/1" data-media>Monday</a></section><section data-arrival><a href="/t/2" data-media>Today</a></section>')
    focusFirstMedia(main)
    expect(document.activeElement?.textContent).toBe('Today')
  })

  it('starts on an empty start point that takes focus itself', () => {
    const main = page('<section><a href="/t/1" data-media>Monday</a></section><section data-arrival tabindex="0">Today, nothing</section>')
    focusFirstMedia(main)
    expect(document.activeElement?.textContent).toBe('Today, nothing')
  })
})
