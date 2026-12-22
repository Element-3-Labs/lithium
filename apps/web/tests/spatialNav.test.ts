import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, installSpatialNav, moveFocus, revealIn } from '../src/lib/spatialNav'

// A tile row on the page, a row further down (under the bar), and the docked player bar.
function page(withLowerRow: boolean) {
  document.body.innerHTML = `
    <main>
      <button id="top" data-box="0,0">Top</button>
      ${withLowerRow ? '<button id="lower" data-box="0,900">Lower</button>' : ''}
    </main>
    <div role="region" aria-label="Now playing: A song">
      <a href="#" id="cover" data-box="0,1000">Cover</a>
      <button id="play" aria-label="Play A song" data-box="100,1000">Play</button>
    </div>`
  document.getElementById('top')!.focus()
}

describe('spatial navigation and the player bar', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [left, top] = (this.dataset.box ?? '0,0').split(',').map(Number)
      return { left, top, width: 80, height: 80, right: left! + 80, bottom: top! + 80, x: left, y: top, toJSON() {} } as DOMRect
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body })
    HTMLElement.prototype.scrollIntoView = () => {}
  })
  afterEach(() => vi.restoreAllMocks())

  it('Down goes to the row under the bar first, and to the bar only at the bottom', () => {
    page(true)
    moveFocus('down')
    expect(document.activeElement?.id).toBe('lower')
    page(false)
    moveFocus('down')
    expect(document.activeElement?.id).toBe('cover')
  })

  it('a list of pages: Up and Down walk it, Right enters the page, Left comes back to the page shown, then the sidebar', () => {
    document.body.innerHTML = `
      <aside data-nav-side><a href="#" id="home" data-box="0,250">Home</a></aside>
      <main>
        <button id="back" data-back data-box="200,0">Back</button>
        <nav data-nav-pages>
          <a href="#" id="one" data-box="200,100">One</a>
          <a href="#" id="two" data-nav-here data-box="200,200">Two</a>
          <a href="#" id="three" data-box="200,300">Three</a>
        </nav>
        <div>
          <button id="tab" data-box="400,100">Tab</button>
          <div data-arrival><button id="first" data-box="400,200">First</button><button id="low" data-box="400,900">Low</button></div>
        </div>
      </main>`
    const walk = (from: string, ...keys: Parameters<typeof moveFocus>[0][]) => {
      document.getElementById(from)!.focus()
      for (const key of keys) moveFocus(key)
      return document.activeElement?.id
    }
    expect(walk('two', 'down')).toBe('three')
    // Its end: never the page beside it, nor the sidebar. Its top: what's over it.
    expect(walk('three', 'down')).toBe('low')
    expect(walk('one', 'up')).toBe('back')
    // Right starts the page where it starts, however far the row is from it.
    expect(walk('three', 'right')).toBe('first')
    // Left from anywhere in the page: the row of the page shown, then the sidebar.
    expect(walk('low', 'left')).toBe('two')
    expect(walk('low', 'left', 'left')).toBe('home')
    expect(walk('home', 'right')).toBe('two')
    // Up and Down in the page stay in it.
    expect(walk('low', 'up')).toBe('first')
  })

  it('OK on a radio button or a checkbox chooses it, without sending the form', () => {
    installSpatialNav()
    const sent = vi.fn((event: Event) => event.preventDefault())
    for (const type of ['radio', 'checkbox']) {
      document.body.innerHTML = `<form><input type="${type}" /><button>Send</button></form>`
      const form = document.querySelector('form')!
      form.addEventListener('submit', sent)
      const input = document.querySelector('input')!
      input.focus()
      const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      input.dispatchEvent(key)
      expect([input.checked, key.defaultPrevented]).toEqual([true, true])
    }
    expect(sent).not.toHaveBeenCalled()
  })

  it('holding Down jumps to the bar’s Play button', () => {
    installSpatialNav()
    page(true)
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('lower')
    now += 100
    press(true) // a repeat before the hold: swallowed
    expect(document.activeElement?.id).toBe('lower')
    now += HOLD_MS
    press(true)
    expect(document.activeElement?.id).toBe('play')
    now += 100
    press(true) // still held: stays on the bar
    expect(document.activeElement?.id).toBe('play')
  })

  it('holding Up opens the full player from a song’s bar, once', () => {
    installSpatialNav()
    page(true)
    document.getElementById('cover')!.insertAdjacentHTML('afterend', '<button id="expand" data-expand data-box="200,1000">A song</button>')
    const opened = vi.fn()
    document.getElementById('expand')!.addEventListener('click', opened)
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', repeat, bubbles: true, cancelable: true }))
    document.getElementById('lower')!.focus()
    press(false)
    expect(document.activeElement?.id).toBe('top')
    now += 100
    press(true) // a repeat before the hold: swallowed
    expect(opened).not.toHaveBeenCalled()
    now += HOLD_MS
    press(true)
    now += 100
    press(true) // still held: opens it once
    expect(opened).toHaveBeenCalledTimes(1)
    expect(document.activeElement?.id).toBe('top')
  })

  it('holding Right opens the queue from a song’s bar, once', () => {
    installSpatialNav()
    page(true)
    document.getElementById('play')!.insertAdjacentHTML('afterend', '<button id="queue" data-queue-button data-box="900,1000">Queue</button>')
    document.getElementById('top')!.insertAdjacentHTML('afterend', '<button id="next" data-box="200,0">Next</button>')
    const opened = vi.fn()
    document.getElementById('queue')!.addEventListener('click', opened)
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('next')
    now += 100
    press(true) // a repeat before the hold: swallowed
    expect(document.activeElement?.id).toBe('next')
    now += HOLD_MS
    press(true)
    now += 100
    press(true)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('holding Left goes to the sidebar’s first item (Home), not its logo or Search', () => {
    installSpatialNav()
    page(true)
    document.body.insertAdjacentHTML('afterbegin', '<aside data-nav-side><a href="/" id="logo" data-box="-300,0">Lithium</a><div data-nav-entry><a href="/search" id="search" data-box="-300,60">Search</a></div><div data-nav-list><a href="/" id="home" data-box="-300,120">Home</a></div></aside>')
    document.getElementById('top')!.insertAdjacentHTML('afterend', '<button id="next" data-box="200,0">Next</button>')
    document.getElementById('next')!.focus()
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('top')
    now += HOLD_MS
    press(true)
    expect(document.activeElement?.id).toBe('home')
    now += 100
    press(true) // still held: stays there
    expect(document.activeElement?.id).toBe('home')
  })

  it('holding Down in the sidebar jumps to the first playlist, then to the profile menu, never to the bar', () => {
    installSpatialNav()
    page(true)
    document.body.insertAdjacentHTML(
      'afterbegin',
      `<aside data-nav-side>
        <div data-nav-list>
          <a href="/" id="home" data-box="-300,120">Home</a>
          <a href="/films" id="films" data-box="-300,160">Films</a>
          <div role="group" data-nav-playlists>
            <button id="heading" data-box="-300,200">Playlists</button><a href="/playlists?new=1" aria-label="New playlist" id="new" data-box="-200,200">+</a>
            <a href="/playlists/1" id="favorites" data-box="-300,240">Favorites</a>
            <a href="/playlists/2" id="later" data-box="-300,280">Later</a>
            <a href="/playlists" id="all" data-box="-300,320">All playlists</a>
          </div>
        </div>
        <button data-nav-profile id="profile" data-box="-300,1100">Alex</button>
      </aside>`,
    )
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const hold = (from: string) => {
      document.getElementById(from)!.focus()
      const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', repeat, bubbles: true, cancelable: true }))
      press(false)
      now += HOLD_MS
      press(true)
      now += 1_000
      return document.activeElement?.id
    }
    expect(hold('home')).toBe('favorites')
    expect(hold('later')).toBe('profile')
    // From the profile menu, the bar stays out of reach.
    expect(hold('profile')).toBe('profile')
    // Closed playlists: their heading.
    document.getElementById('favorites')!.remove()
    document.getElementById('later')!.remove()
    document.getElementById('all')!.remove()
    expect(hold('home')).toBe('heading')
  })

  it('without a song’s bar, held Right keeps moving right', () => {
    installSpatialNav()
    page(true)
    document.querySelector('[role="region"]')!.remove()
    document.getElementById('top')!.insertAdjacentHTML('afterend', '<button id="b" data-box="200,0">B</button><button id="c" data-box="400,0">C</button>')
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('b')
    now += HOLD_MS
    press(true)
    expect(document.activeElement?.id).toBe('c')
  })

  it('without a song’s bar, held Up keeps moving up', () => {
    installSpatialNav()
    page(true)
    document.getElementById('top')!.insertAdjacentHTML('afterend', '<button id="middle" data-box="0,450">Middle</button>')
    document.getElementById('lower')!.focus()
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const press = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', repeat, bubbles: true, cancelable: true }))
    press(false)
    expect(document.activeElement?.id).toBe('middle')
    now += HOLD_MS
    press(true)
    expect(document.activeElement?.id).toBe('top')
  })

  it('only Up leaves the bar', () => {
    page(false)
    document.body.insertAdjacentHTML('beforeend', '<button id="behind" data-box="0,1100">Behind</button><button id="beside" data-box="300,1000">Beside</button>')
    document.getElementById('play')!.focus()
    expect(moveFocus('down')).toBe(false)
    expect(moveFocus('right')).toBe(false) // the page's button beside the bar isn't reached
    expect(document.activeElement?.id).toBe('play')
    moveFocus('left')
    expect(document.activeElement?.id).toBe('cover')
    moveFocus('up')
    expect(document.activeElement?.id).toBe('top')
  })

  it('Left and Right stay in a tile row: never to the buttons over it', () => {
    document.body.innerHTML = `
      <nav><a href="#" id="side" data-box="-200,0" style="">Home</a></nav>
      <button id="show-all" data-box="180,100">Show all</button>
      <div data-nav-row data-box="0,200">
        <a href="#" id="one" data-box="0,200">One</a>
        <a href="#" id="two" data-box="100,200">Two</a>
        <a href="#" id="three" data-box="400,200">Three</a>
      </div>`
    document.getElementById('two')!.focus()
    moveFocus('right')
    expect(document.activeElement?.id).toBe('three')
    expect(moveFocus('right')).toBe(false)
    expect(document.activeElement?.id).toBe('three')
    moveFocus('up')
    expect(document.activeElement?.id).toBe('show-all')
  })

  it('Left goes through a row’s tiles, scrolled away ones too, before the sidebar', () => {
    document.body.innerHTML = `
      <nav><a href="#" id="side" data-box="-100,200">Home</a></nav>
      <div data-nav-row data-box="0,200">
        <a href="#" id="hidden" data-box="-300,200">Scrolled away</a>
        <a href="#" id="first" data-box="0,200">First</a>
      </div>`
    document.getElementById('first')!.focus()
    moveFocus('left') // the sidebar is nearer, but the row's tiles come first
    expect(document.activeElement?.id).toBe('hidden')
    // Focused, it scrolls into view: the row moves right, past the sidebar.
    for (const [id, x] of [['hidden', 0], ['first', 300]] as const) document.getElementById(id)!.dataset.box = `${x},200`
    moveFocus('left')
    expect(document.activeElement?.id).toBe('side')
  })
})

describe('moving in the sidebar', () => {
  afterEach(() => vi.restoreAllMocks())

  it('scrolls the sidebar only, never the page', () => {
    document.body.innerHTML = `
      <aside data-nav-side id="side">
        <div id="list">
          <button id="a">A</button><button id="b">B</button>
        </div>
      </aside>`
    // B sits 30px below the list's visible area; the list is 0..100, the aside 0..200.
    const boxes: Record<string, [number, number]> = { a: [0, 40], b: [110, 130], list: [0, 100], side: [0, 200] }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [top, bottom] = boxes[this.id] ?? [0, 0]
      const list = document.getElementById('list')!
      const shift = this.id === 'a' || this.id === 'b' ? list.scrollTop : 0
      return { top: top - shift, bottom: bottom - shift, left: 0, right: 80, width: 80, height: bottom - top, x: 0, y: top - shift, toJSON() {} } as DOMRect
    })
    let pageScrolled = false
    HTMLElement.prototype.scrollIntoView = () => (pageScrolled = true)
    const list = document.getElementById('list')!
    let scrollTop = 0
    Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => scrollTop, set: (v: number) => (scrollTop = v) })
    revealIn(document.getElementById('b')!, document.getElementById('side')!)
    expect(scrollTop).toBe(30)
    expect(pageScrolled).toBe(false)
  })
})

describe('the first arrow with nothing focused', () => {
  afterEach(() => vi.restoreAllMocks())

  it('starts in the page, never on Back', () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body })
    document.body.innerHTML = '<header><a href="/">Logo</a></header><main><button data-back>Back</button><a href="/x" id="first">First</a></main>'
    ;(document.activeElement as HTMLElement | null)?.blur()
    moveFocus('down')
    expect(document.activeElement?.id).toBe('first')
  })
})
