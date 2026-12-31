/** What only Lithium's own visualizers may do, besides `sdk.ts`: move the player's controls, or use the app's own parts (web visualizers/builtin.ts). */
import type { Entry } from '@lithium/core'
import type { ComponentType } from 'react'
import type { SharedValue } from 'react-native-reanimated'
import type { Visualizer } from './sdk'

export interface BuiltIn extends Visualizer {
  /** In place of the covers: the queue. Not drawn while there's none. */
  Queue?: ComponentType<{ items: Entry[]; index: number; height: number; paused: boolean; onToggle: () => void }>
  /** Behind the seekbar, which starts at `join` and is `width` long; `y`: its middle, `handle`: how far it is (0 to 1); `taken`: the lyrics are in the square. */
  Line?: ComponentType<{ y: number; join: number; width: number; handle: SharedValue<number>; playing: boolean; taken: boolean }>
  /** `middle`: the seekbar in the very middle of the screen. */
  layout?: 'middle'
  /** It's in its song's colours also where the app isn't. */
  tinted?: boolean
}

export { Focusable } from '@/components/Focusable'
export { type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
export { Cover, PreviewTag } from '@/components/music/MusicBar'
export { jump, nowPlaying } from '@/lib/queue'
export { colors, layout, px, radius, space, type } from '@/theme'
