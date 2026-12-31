/**
 * All that a visualizer (what the full-screen player shows in the cover's place and behind it) may use of
 * Lithium: each is a folder here, on its own, which imports from this file, from its own folder and from packages,
 * and nothing else (`fence.test.ts`). It's told what plays, and gives back what to draw (README.md).
 */
import type { LucideIcon } from 'lucide-react'
import type { ComponentType, ReactNode, RefObject } from 'react'

export type Palette = { background: string; accent: string; text: string }

/** What plays. */
export interface Song {
  /** What tells one play from the next. */
  key?: string | number
  title: string
  server?: string
  /** Null: it has no cover, or one that can't be had. */
  poster: string | null
  /** Its cover's colours; null without any, or when the person turned them off. */
  colors: Palette | null
}
/** What a visualizer is told, at each change. */
export interface Stage {
  song: Song
  /** The music plays, and the player shows: nothing should run otherwise. */
  playing: boolean
  /** Where the song is (s). */
  position: number
  /** The song's sound, for `useHearing`, `listenDrums` and `hearBass`; null: it can't be heard here (another device plays it). */
  sound?: HTMLMediaElement | null
}
/** For what is drawn behind the whole player. */
export interface SceneProps extends Stage {
  /** The cover's square, and the names and controls: where they are on the screen. */
  room: RefObject<HTMLElement | null>
  text: RefObject<HTMLElement | null>
  /** The lyrics are in the square. */
  taken: boolean
  /** The person hid the names and controls. */
  bare: boolean
  /** It can't be drawn here: the covers show in its place until the app starts again. */
  onFail: () => void
}
/** For one cover: the playing song's, or one that leaves or comes. */
export interface CoverProps extends Stage {
  cover: { server?: string; poster?: string | null }
  /** It's the playing song's. */
  now: boolean
  /** The cover, loading by itself and filling its place; null without one. */
  picture: ReactNode
  /** To call once it can be shown, when there's no `picture` to wait for. */
  onReady?: () => void
}
export interface BackdropProps {
  cover: { server?: string; poster?: string | null }
  playing: boolean
  /** At a change of song: it comes, it leaves, or it waits for its turn. */
  role?: 'in' | 'out' | 'hidden'
  onReady?: () => void
}

/** A switch at the cover's bottom right, kept on the device. */
export interface Option {
  id: string
  label: string
  icon: LucideIcon
  /** Where it's kept, and whether it's on until the person says. */
  key: string
  on: boolean
  /** It only shows when the song's sound can be heard here. */
  needsSound?: boolean
}
/** What's known of a visualizer before it's loaded: `manifest.ts` in its folder. */
export interface Manifest {
  /** Kept on people's devices: it never changes. */
  id: string
  label: string
  /** Its place in the menu. */
  order: number
  options?: Option[]
  /** Whether this device can draw it. */
  canDraw?: () => boolean
  load: () => Promise<{ default: Visualizer }>
}
/** What it draws: any of these, the player does the rest. `view.tsx` in its folder. */
export interface Visualizer {
  /** Behind the whole player, one for all songs; without it, the blurred cover. */
  Scene?: ComponentType<SceneProps>
  /** The cover's square: `cover` draws each song's (they slide, and can be swiped), `empty` leaves it to the scene. Without it, the covers. */
  Cover?: ComponentType<CoverProps>
  empty?: boolean
  /** Around the covers, to move them all. */
  Frame?: ComponentType<{ sound: HTMLMediaElement | null; playing: boolean; children: ReactNode }>
  /** In place of a blurred cover, for a song without one. */
  Backdrop?: ComponentType<BackdropProps>
  /** No cover shows, even for the songs that have one. */
  ignoresCovers?: boolean
  /** It can be looked at alone: a button hides the names and controls. */
  hides?: boolean
}

/** The song's sound: its bands (`useHearing`), its bass now (`hearBass`), its drums (`listenDrums`). */
export { useHearing } from '@/hooks/useHearing'
export { listenDrums } from '@/lib/listenDrums'
export { hearBass } from '@/lib/membrane'
/** The song turns on a record, until the returned function is called: it slows down as it's paused, and gathers speed as it plays again. */
export { onRecord } from '@/lib/turntable'
/** The logo which stands for music without a cover: Lithium's, or the server's own. */
export { useLogo, useMark } from '@/lib/playerLogo'
/** The person's choice for one of its options. */
export { optionOf } from './options'
export { isTv } from '@/lib/tv'
export { cn } from '@/lib/utils'
/** When the player last opened (ms): it slides in for half a second, and heavy work waits for that. */
export { openedAt } from '@/lib/nowPlaying'
