/**
 * What only Lithium's own visualizers may do, besides `sdk.ts`: change the player's controls, or use the app's own parts.
 * Never for one made by somebody else: it could hide Stop, or act as the person.
 */
import type { ComponentType, CSSProperties } from 'react'
import type { ScrubberProps } from '@/components/player/Scrubber'
import type { Entry } from '@/lib/queue'
import type { Manifest, SceneProps, Song, Visualizer } from './sdk'

export interface BuiltIn extends Visualizer {
  /** In place of the covers: the queue. Not drawn while there's none. */
  Queue?: ComponentType<{ items: Entry[]; index: number; paused: boolean; loading?: boolean; onToggle: () => void; onPlay: (index: number) => void | Promise<void> }>
  Seekbar?: ComponentType<ScrubberProps & Pick<SceneProps, 'song' | 'playing' | 'sound' | 'room' | 'taken'>>
  Title?: ComponentType<{ title: string }>
  /** On the whole player, for its stylesheet: the player's parts are marked `data-part` (names, title, times, controls, block, lyrics). */
  className?: string
  style?: (song: Song) => CSSProperties
  /** `middle`: the seekbar in the very middle of the screen, and the square beside it or over it. */
  layout?: 'middle'
  /** The controls stand at an angle: the arrow keys go by where they'd be without it. */
  turned?: boolean
  /** It's in its song's colours also where the app isn't: on a TV, and for another device's song. */
  tinted?: boolean
}
export type BuiltInManifest = Omit<Manifest, 'load'> & { load: () => Promise<{ default: BuiltIn }> }

export { default as Scrubber, type ScrubberProps } from '@/components/player/Scrubber'
export { ItemContextMenu } from '@/components/ItemMenu'
export { EntryFace, placesOf } from '@/components/QueueEntry'
export { LIGHT_ROW, useProgressive } from '@/hooks/useProgressive'
export { useNav } from '@/lib/nav'
export { leaveNowPlaying } from '@/lib/nowPlaying'
export { type Entry, entryLine } from '@/lib/queue'
