/**
 * All that a visualizer (what the full player shows in the cover's place and behind it) may use of Lithium on
 * the Apple TV: the web's `visualizers/sdk.ts`, for native views. Each is a folder here, on its own, which imports
 * from this file, from its own folder and from packages, and nothing else (`fence.test.ts`).
 */
import type { LucideIcon } from 'lucide-react-native'
import type { ComponentType, ReactNode } from 'react'

export type Palette = { background: string; accent: string; text: string }

/** What plays. */
export interface Song {
  title: string
  /** Null: it has no cover, or one that can't be had. */
  poster: string | null
  /** Its cover's colours; null without any, or when the person turned them off. */
  colors: Palette | null
}
/** What a visualizer is told, at each change. */
export interface Stage {
  song: Song
  playing: boolean
  /** Where the song is (s). */
  position: number
  /** The song can be heard (`hearBass`, `hearSpectrum`), and its file read (`songDrums`); null: it can't. */
  sound: { url: string | null } | null
}
/** For what is drawn behind the whole player. */
export interface SceneProps extends Stage {
  /** The cover's square: its middle on the screen, and its side. */
  middle: { x: number; y: number }
  size: number
}
/** For one cover: the playing song's, or one that leaves or comes. */
export interface CoverProps extends Stage {
  size: number
  /** The cover, with corners this round; null without one. */
  picture: ((rounded: number) => ReactNode) | null
}

/** A switch at the cover's bottom right, kept on this TV. */
export interface Option {
  label: string
  icon: LucideIcon
  /** Where it's kept, and whether it's on until the person says. */
  key: string
  on: boolean
  /** It only shows when the song can be heard. */
  needsSound?: boolean
}
/** `manifest.ts` in its folder. */
export interface Manifest {
  /** Kept on people's devices: it never changes, and is the web's. */
  id: string
  label: string
  options?: Option[]
}
/** What it draws: any of these, the player does the rest. `view.tsx` in its folder. */
export interface Visualizer {
  /** Behind the whole player, one for all songs; without it, the blurred cover. */
  Scene?: ComponentType<SceneProps>
  /** Each song's square. Without it, the covers; `empty`: nothing. */
  Cover?: ComponentType<CoverProps>
  empty?: boolean
  /** Around the covers, to move them all. */
  Frame?: ComponentType<{ sound: Stage['sound']; playing: boolean; children: ReactNode }>
  /** In place of a blurred cover, for a song without one. */
  Backdrop?: ComponentType<{ playing: boolean }>
  /** No cover shows, even for the songs that have one. */
  ignoresCovers?: boolean
}

/** The song's sound: its bass now, its bands, its drums. */
export { hearBass, hearSpectrum, songDrums } from '@/lib/membrane'
/** The song slows down and gathers speed with the record that shows. */
export { onRecord } from '@/lib/membrane'
/** The logo which stands for music without a cover: Lithium's, or the server's own. */
export { useLogo, useMark } from '@/lib/playerLogo'
/** The colours of the page under the player. */
export { useTheme } from '@/lib/artwork'
/** The person's choice for one of its options. */
export { optionOf } from './options'
