import type { Schemas } from '@lithium/api-client'

export type Equalizer = Schemas['Equalizer']

/**
 * The built-in presets' ids and names, in the web's order (web lib/equalizer.ts `PRESETS`; the
 * server knows their ids and curves).
 */
export const PRESETS: { id: string; name: string }[] = [
  { id: 'flat', name: 'Flat' },
  { id: 'rock', name: 'Rock' },
  { id: 'pop', name: 'Pop' },
  { id: 'dance', name: 'Dance' },
  { id: 'electronic', name: 'Electronic' },
  { id: 'hip-hop', name: 'Hip-hop' },
  { id: 'rnb', name: 'R&B' },
  { id: 'jazz', name: 'Jazz' },
  { id: 'classical', name: 'Classical' },
  { id: 'acoustic', name: 'Acoustic' },
  { id: 'vocal', name: 'Vocal' },
  { id: 'bass-boost', name: 'Bass boost' },
  { id: 'treble-boost', name: 'Treble boost' },
  { id: 'loudness', name: 'Loudness' },
]

/** Off, flat: the equalizer of an account that never set one. */
export const OFF: Equalizer = { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, custom: [], styles: [], genre_presets: false }

/** The presets to choose for all music: built-in, the person's own, and their own curve (made on another device). */
export const presetOptions = (eq: Equalizer) => [
  ...PRESETS.map((p) => ({ value: p.id, label: p.name })),
  ...(eq.custom ?? []).map((p) => ({ value: p.id, label: p.name })),
  { value: 'custom', label: 'Custom (your own curve)' },
]
