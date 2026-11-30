import { describe, expect, it } from 'vitest'
import { playerAction } from '../src/lib/playerKeys'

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
