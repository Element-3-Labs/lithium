import { describe, expect, it } from 'vitest'
import { playerAction } from '@/lib/playerKeys'
import { type Device, shortcutsFor } from '@/lib/shortcuts'

const device = (d: Partial<Device>): Device => ({ tv: false, desktop: false, mac: false, voice: false, palette: true, ...d })
const all = (d: Device) => shortcutsFor(d).flatMap((g) => g.items)
const keysOf = (d: Device, does: string) => all(d).find((s) => s.does === does)?.keys

describe('shortcutsFor', () => {
  it('a Mac desktop app: ⌘ and ⌥, history keys, the voice key', () => {
    const mac = device({ mac: true, desktop: true, voice: true })
    expect(keysOf(mac, 'Find a title, a page or a setting')).toEqual(['⌘P'])
    expect(keysOf(mac, 'Actions on this page')).toEqual(['⇧⌘P'])
    expect(keysOf(mac, 'Ask the assistant')).toEqual(['⌘I'])
    expect(keysOf(mac, 'Back in history')).toEqual(['⌘[', '⌥←'])
    expect(keysOf(mac, 'Voice command: speak while holding')).toEqual(['⌥Space'])
    expect(keysOf(mac, 'Go back to the page above')).toEqual(['Esc', 'Delete'])
  })

  it('a Windows browser: Ctrl, no history keys, no voice key without speech', () => {
    const windows = device({})
    expect(keysOf(windows, 'Find a title, a page or a setting')).toEqual(['Ctrl P'])
    expect(keysOf(windows, 'Back in history')).toBeUndefined()
    expect(keysOf(windows, 'Voice command: speak while holding')).toBeUndefined()
    expect(all(windows).find((s) => s.does === 'Open its menu' && !s.hold)?.keys).toEqual(['Menu', 'Shift F10'])
  })

  it('a TV: OK, Back and the D-pad; no palette, letters or modifiers', () => {
    const tv = device({ tv: true, palette: false, voice: true })
    const shown = all(tv)
    expect(shown.some((s) => s.keys.some((k) => /Ctrl|⌘|Esc|Enter|Alt|^[A-Z]$/.test(k)))).toBe(false)
    expect(keysOf(tv, 'Find a title, a page or a setting')).toBeUndefined()
    expect(keysOf(tv, 'Go back to the page above')).toEqual(['Back'])
    expect(keysOf(tv, 'Move to the next item in that direction')).toEqual(['D-pad'])
    expect(keysOf(tv, 'Play or pause, with the controls hidden')).toEqual(['OK'])
    expect(shown.find((s) => s.does === 'Open its menu' && s.hold)?.keys).toEqual(['OK'])
    expect(keysOf(tv, 'Back 10 seconds, with the controls hidden')).toEqual(['←'])
  })

  it('lists the video player keys the player really has', () => {
    const raw: Record<string, string> = { Space: ' ', Esc: 'Escape', '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown' }
    const player = shortcutsFor(device({})).find((g) => g.group === 'Video player')!
    for (const s of player.items.filter((i) => i.action)) {
      for (const key of s.keys) expect(playerAction(raw[key] ?? key, { controlsVisible: false, tv: false, panelOpen: false }), `${key}: ${s.does}`).toBe(s.action)
    }
  })
})
