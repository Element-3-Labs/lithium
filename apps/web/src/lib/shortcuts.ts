import type { PlayerAction } from './playerKeys'
import { createStore } from './store'
import { isTv } from './tv'

/** The open shortcuts dialog (one, in the default layout) and what gets focus back when it closes. */
export const shortcutsOpen = createStore<{ opener: Element | null } | null>(null)
export const openShortcuts = (opener: Element | null = document.activeElement) => shortcutsOpen.set({ opener })

/** A keyboard or a remote: TV mode, or a device that isn't touch-only (a tablet with a trackpad keyboard counts). */
export const keyboardOrRemote = () => isTv() || !matchMedia('(hover: none) and (pointer: coarse)').matches

/** What decides which shortcuts this device has, and how its keys are named. */
export type Device = {
  /** TV mode: a remote (OK, Back, the D-pad, Play/Pause; no letters). */
  tv: boolean
  /** The desktop app (its history keys). */
  desktop: boolean
  /** ⌘ ⌥ ⇧ rather than Ctrl, Alt, Shift. */
  mac: boolean
  /** The voice key works (`canListen()`). */
  voice: boolean
  /** The Find and Actions palettes open from the keyboard (not on a TV or a TV's browser). */
  palette: boolean
}

/** A key as written below: a letter, an arrow, or one of the named keys of `label`. */
type Combo = string[]

type Shortcut = {
  /** Alternatives, each a combination pressed together. */
  keys: Combo[]
  hold?: boolean
  does: string
  /** Said instead on a TV, where the remote changes what it does. */
  tvDoes?: string
  only?: (d: Device) => boolean
  /** The video player's action for these keys (checked against `playerAction` in the tests). */
  action?: PlayerAction
}

const SHORTCUTS: { group: string; items: Shortcut[] }[] = [
  {
    group: 'Everywhere',
    items: [
      { keys: [['Mod', 'P']], does: 'Find a title, a page or a setting', only: (d) => d.palette },
      { keys: [['Mod', 'Shift', 'P']], does: 'Actions on this page', only: (d) => d.palette },
      { keys: [['Alt', 'Space']], hold: true, does: 'Voice command: speak while holding', only: (d) => d.voice && !d.tv },
      { keys: [['Mod', 'I']], does: 'Ask the assistant', only: (d) => d.palette },
      { keys: [['Space']], does: 'Play or pause what is playing' },
      { keys: [['N']], does: 'Open the song playing full screen' },
      { keys: [['Q']], does: 'Show the queue' },
      { keys: [['Mod', '['], ['Alt', '←']], does: 'Back in history', only: (d) => d.desktop },
      { keys: [['Mod', ']'], ['Alt', '→']], does: 'Forward in history', only: (d) => d.desktop },
    ],
  },
  {
    group: 'Moving around',
    items: [
      { keys: [['Arrows']], does: 'Move to the next item in that direction' },
      { keys: [['Back'], ['Backspace']], does: 'Go back to the page above' },
      { keys: [['↑']], hold: true, does: 'Open the song playing full screen' },
      { keys: [['↓']], hold: true, does: 'Jump to the music bar (in the sidebar: to the playlists, then your profile)' },
      { keys: [['→']], hold: true, does: 'Open the queue, while music plays' },
      { keys: [['←']], hold: true, does: 'Go to the sidebar' },
    ],
  },
  {
    group: 'Titles and tiles',
    items: [
      { keys: [['OK']], does: 'Open it' },
      { keys: [['OK']], hold: true, does: 'Open its menu' },
      { keys: [['Menu'], ['Shift', 'F10']], does: 'Open its menu' },
      { keys: [['Alt', '↑'], ['Alt', '↓']], does: 'Move a song up or down in the queue or a playlist' },
    ],
  },
  {
    group: 'Sliders (volume, seek bar, equalizer)',
    items: [
      { keys: [['OK']], does: 'Start adjusting, then keep the value' },
      { keys: [['←'], ['→']], does: 'Change the value while adjusting' },
      { keys: [['Back']], does: 'Stop adjusting and undo the change' },
    ],
  },
  {
    group: 'Downloads',
    items: [
      { keys: [['P']], does: 'Pause or resume the download with focus, or the picked ones', only: (d) => !d.tv },
      { keys: [['Delete'], ['Mod', 'Backspace']], does: 'Remove the download with focus, or the picked ones', only: (d) => !d.tv },
      { keys: [['Mod', 'A']], does: 'Pick every download shown', only: (d) => !d.tv },
      { keys: [['/']], does: 'Search downloads', only: (d) => !d.tv },
      { keys: [['Back']], does: 'Stop picking', only: (d) => !d.tv },
    ],
  },
  {
    group: 'Video player',
    items: [
      { keys: [['Space'], ['K']], does: 'Play or pause', action: 'toggle' },
      { keys: [['OK']], does: 'Play or pause, with the controls hidden', only: (d) => d.tv },
      { keys: [['←'], ['J']], does: 'Back 10 seconds', tvDoes: 'Back 10 seconds, with the controls hidden', action: 'back10' },
      { keys: [['→'], ['L']], does: 'Forward 30 seconds', tvDoes: 'Forward 30 seconds, with the controls hidden', action: 'forward30' },
      { keys: [['↑']], does: 'Volume up', tvDoes: 'Volume up, with the controls hidden', action: 'volumeUp' },
      { keys: [['↓']], does: 'Volume down', tvDoes: 'Volume down, with the controls hidden', action: 'volumeDown' },
      { keys: [['F']], does: 'Full screen', action: 'fullscreen' },
      { keys: [['M']], does: 'Mute', action: 'mute' },
      { keys: [['S']], does: 'Next subtitles', action: 'nextSubtitle' },
      { keys: [['I']], does: 'Stream info', action: 'info' },
      { keys: [['N']], does: 'Next episode', action: 'nextEpisode' },
      { keys: [['Back']], does: 'Close a panel, then the player', action: 'close' },
    ],
  },
]

/** How a key is named on the device; `null`: it has no such key. */
function label(key: string, d: Device): string | null {
  const names: Record<string, [string | null, string | null, string]> = {
    // [TV, Mac, elsewhere]
    Mod: [null, '⌘', 'Ctrl'],
    Shift: [null, '⇧', 'Shift'],
    Alt: [null, '⌥', 'Alt'],
    OK: ['OK', 'Enter', 'Enter'],
    Back: ['Back', 'Esc', 'Esc'],
    Space: ['Play/Pause', 'Space', 'Space'],
    Arrows: ['D-pad', 'Arrow keys', 'Arrow keys'],
    Backspace: [null, 'Delete', 'Backspace'],
    // The key that deletes forward (fn-Delete on a Mac laptop).
    Delete: [null, '⌦', 'Delete'],
    Menu: [null, null, 'Menu'],
    F10: [null, 'F10', 'F10'],
  }
  const name = names[key]
  if (name) return d.tv ? name[0] : d.mac ? name[1] : name[2]
  // A remote has arrows, but no letters or symbols.
  return d.tv && !/^[←↑→↓]$/.test(key) ? null : key
}

const MAC_ORDER = ['Mod', 'Shift', 'Alt']

/** A combination as shown (⇧⌘P on a Mac, Ctrl Shift P elsewhere), or `null` when the device lacks one of its keys. */
function comboLabel(combo: Combo, d: Device): string | null {
  // A Mac writes its modifiers in its own order: ⌥⇧⌘.
  const keys = d.mac ? [...combo].sort((a, b) => MAC_ORDER.indexOf(b) - MAC_ORDER.indexOf(a)) : combo
  const names = keys.map((k) => label(k, d))
  return names.includes(null) ? null : names.join(d.mac ? '' : ' ')
}

export type ShownShortcut = { keys: string[]; hold: boolean; does: string; action?: PlayerAction }

/** The shortcuts this device has, by group, with its own names for the keys. */
export function shortcutsFor(d: Device): { group: string; items: ShownShortcut[] }[] {
  return SHORTCUTS.map(({ group, items }) => ({
    group,
    items: items.flatMap(({ keys, hold, does, tvDoes, only, action }) => {
      if (only && !only(d)) return []
      const shown = keys.map((c) => comboLabel(c, d)).filter((k): k is string => k !== null)
      return shown.length ? [{ keys: shown, hold: !!hold, does: d.tv ? (tvDoes ?? does) : does, action }] : []
    }),
  })).filter((g) => g.items.length)
}
