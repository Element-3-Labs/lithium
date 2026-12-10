import { afterEach, describe, expect, it } from 'vitest'
import { pageSpaceToggles, playerAction } from '../src/lib/playerKeys'

const desktop = { controlsVisible: true, tv: false, panelOpen: false }
const tvVisible = { controlsVisible: true, tv: true, panelOpen: false }
const tvHidden = { controlsVisible: false, tv: true, panelOpen: false }

describe('player keys', () => {
  it('toggles play with Space, K and the media key', () => {
    for (const key of [' ', 'k', 'K', 'MediaPlayPause']) expect(playerAction(key, desktop)).toBe('toggle')
  })
  it('seeks with arrows and J / L on desktop', () => {
    expect(playerAction('ArrowLeft', desktop)).toBe('back10')
    expect(playerAction('j', desktop)).toBe('back10')
    expect(playerAction('ArrowRight', desktop)).toBe('forward30')
    expect(playerAction('l', desktop)).toBe('forward30')
  })
  it('leaves arrows to focus navigation on a TV while the controls show', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) expect(playerAction(key, tvVisible)).toBeNull()
    expect(playerAction('ArrowRight', tvHidden)).toBe('forward30')
    expect(playerAction('ArrowLeft', tvHidden)).toBe('back10')
    expect(playerAction('l', tvVisible)).toBe('forward30')
  })
  it('plays or pauses with OK on a TV while the controls are hidden, unless on Skip or Up next', () => {
    expect(playerAction('Enter', tvHidden)).toBe('toggle')
    expect(playerAction('Enter', tvVisible)).toBeNull()
    expect(playerAction('Enter', { ...tvHidden, onControls: false })).toBeNull()
    expect(playerAction('Enter', { ...tvHidden, panelOpen: true })).toBeNull()
  })
  it('changes volume with up and down', () => {
    expect(playerAction('ArrowUp', desktop)).toBe('volumeUp')
    expect(playerAction('ArrowDown', tvHidden)).toBe('volumeDown')
  })
  it('maps the letter shortcuts', () => {
    expect(playerAction('f', desktop)).toBe('fullscreen')
    expect(playerAction('M', desktop)).toBe('mute')
    expect(playerAction('s', desktop)).toBe('nextSubtitle')
    expect(playerAction('i', desktop)).toBe('info')
    expect(playerAction('n', desktop)).toBe('nextEpisode')
    expect(playerAction('x', desktop)).toBeNull()
    expect(playerAction('Enter', desktop)).toBeNull()
  })
  it('closes the open panel first, then the player', () => {
    expect(playerAction('Escape', { ...desktop, panelOpen: true })).toBe('closePanel')
    expect(playerAction('Escape', desktop)).toBe('close')
  })
})

describe('Space on the page', () => {
  afterEach(() => document.body.replaceChildren())
  const press = (target: Element, init: KeyboardEventInit = {}) => {
    let toggles = false
    const listen = (event: Event) => (toggles = pageSpaceToggles(event as KeyboardEvent))
    addEventListener('keydown', listen)
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, ...init }))
    removeEventListener('keydown', listen)
    return toggles
  }
  const add = (html: string) => {
    document.body.insertAdjacentHTML('beforeend', html)
    return document.body.lastElementChild!
  }

  it('plays or pauses from the page and from links', () => {
    expect(press(document.body)).toBe(true)
    expect(press(add('<a href="/title/x">Muse</a>'))).toBe(true)
  })

  it('plays or pauses from buttons too', () => {
    expect(press(add('<button>Play</button>'))).toBe(true)
    expect(press(add('<div role="button" tabindex="0">Muse</div>'))).toBe(true)
  })

  it('leaves Space to form fields', () => {
    expect(press(add('<input>'))).toBe(false)
    expect(press(add('<button role="switch">Sounds</button>'))).toBe(false)
    expect(press(add('<div role="option">Muse</div>'))).toBe(false)
    expect(press(add('<div contenteditable="true"></div>'))).toBe(false)
  })

  it('ignores modified and handled presses, and other keys', () => {
    expect(press(document.body, { metaKey: true })).toBe(false)
    expect(press(document.body, { key: 'k' })).toBe(false)
    const handled = add('<div></div>')
    handled.addEventListener('keydown', (e) => e.preventDefault())
    expect(press(handled)).toBe(false)
  })

  it('stays out of dialogs, except the full-screen player', () => {
    add('<div role="dialog" data-player></div>')
    expect(press(document.body)).toBe(true)
    add('<div role="dialog">Trailer</div>')
    expect(press(document.body)).toBe(false)
  })
})
